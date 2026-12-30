import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { captureExecute } from "crustjs/testing";

import { fakeHerdr, project, tempDir } from "../../tests/unit/helpers";
import { type Agent, instructions, type Task } from "../agent/agent";
import { GENERATE_SKILL } from "../generate/generate";
import { CONFIG, CONFIG_FILE } from "../config/config";
import { BOARD_SPEC, SPECS, SPECS_FILE } from "../init/init";
import { scaffoldContent } from "../scaffold/scaffold";
import type { Run } from "../test/run";
import { cli, progressSeconds } from "./cli";

const tasks: Task[] = [];
/** What the agent says: "done", unless a test says otherwise. */
let said = "done";
/** The summary line the agent ends generating with, when `summarises`. */
const SUMMARY = "Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.";
/** True when the agent, asked to generate, ends with the summary line, as `gg apply` needs it to. */
let summarises = false;
/** An agent that only says what `said` holds, then, generating, the summary line if it `summarises`. */
const agent: Agent = async (task, watcher) => {
  tasks.push(task);
  watcher.thinking();
  watcher.says(said);
  if (summarises && task.prompt.startsWith(instructions(GENERATE_SKILL))) {
    watcher.says(SUMMARY);
    return { failure: undefined, output: SUMMARY };
  }
  return { failure: undefined, output: said };
};

/** The programs `gg test` ran, each as its command line. */
const ran: string[] = [];
/** Runs no program: each suite passes one test. */
const fakeRun: Run = async (command, args) => {
  ran.push([command, ...args].join(" "));
  const stdout = command === "sh" ? "did it\n" : " 1 pass\n 0 fail\n";
  return { code: 0, stdout, stderr: "" };
};

/** Runs gg in the project directory `cwd`, configured by `env`, with `stdin`. */
function gg(argv: string[], cwd = project(), options: { env?: Record<string, string>; stdin?: string } = {}) {
  return captureExecute(cli(agent, fakeRun), argv, { cwd, env: options.env ?? {}, stdin: options.stdin });
}

/** A project directory whose specs hold three items, in a spec a bdd covers. */
function specsProject(): string {
  const root = project();
  mkdirSync(join(root, "specs"));
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n- 2 two\n- 3 three\n");
  mkdirSync(join(root, "tests/bdd/features"), { recursive: true });
  writeFileSync(join(root, "tests/bdd/features/a.feature"), "Feature: a\n");
  return root;
}

test("no command, or one gg does not have, is a usage error", async () => {
  const none = await gg([]);
  expect(none).toMatchObject({ exitCode: 2, stdout: "" });
  expect(none.stderr).toContain("Usage:\n  gg [options]");
  expect(none.stderr).toContain("  generate ");
  expect(none.stderr).not.toContain("hook");
  expect(none.stderr).toEndWith("\n");
  const unknown = await gg(["nope"]);
  expect(unknown).toMatchObject({ exitCode: 2, stdout: "" });
  expect(unknown.stderr).toStartWith('Error: Unknown command "nope"');
});

test("generate runs the agent, configured through the environment", async () => {
  const root = specsProject();
  const refused = await gg(["generate"], root);
  expect(refused).toMatchObject({ exitCode: 1, stdout: "" });
  expect(refused.stderr).toStartWith("gg: refusing to generate: 3 added or modified specs");
  tasks.length = 0;
  expect(await gg(["generate", "--force"], root)).toEqual({ exitCode: 0, stdout: "⏺ done\n", stderr: "" });
  expect(tasks).toMatchObject([{ cwd: root, model: undefined, agentDir: undefined }]);
  const env = { GG_MODEL: "fake/fake", PI_CODING_AGENT_DIR: "/pi", GG_PROGRESS_INTERVAL: "2" };
  expect(await gg(["generate", "--force", "--verbose"], root, { env })).toEqual({ exitCode: 0, stdout: "⏺ done\n", stderr: "thinking ...\n" });
  expect(tasks[1]).toMatchObject({ cwd: root, model: "fake/fake", agentDir: "/pi", progress: { every: 2000 } });
  expect(tasks[0]).toMatchObject({ progress: { every: 300_000 } });
});

test("the agent is asked for a progress overview every 5 minutes, unless the environment says how many seconds", () => {
  expect(progressSeconds(undefined)).toBe(300);
  expect(progressSeconds("soon")).toBe(300);
  expect(progressSeconds("0")).toBe(300);
  expect(progressSeconds("-1")).toBe(300);
  expect(progressSeconds("1.5")).toBe(1.5);
});

test("apply plans with --fix and then generates, configured through the environment", async () => {
  const root = specsProject();
  said = "[]";
  summarises = true;
  tasks.length = 0;
  const env = { GG_MODEL: "fake/fake", PI_CODING_AGENT_DIR: "/pi", GG_PROGRESS_INTERVAL: "60" };
  const ran = await gg(["apply"], root, { env, stdin: "" });
  expect(ran).toMatchObject({ exitCode: 0, stderr: "" });
  expect(ran.stdout).toEndWith(`Lint: 0 changed, 0 rejected, 0 previously passing (ignored).\n⏺ []\n\n${SUMMARY}\n`);
  // The plan, then the bdd agent adding the scenarios of the added items (spec: cli-plan-plan-1.22), then generate.
  expect(tasks).toMatchObject([
    { cwd: root, model: "fake/fake", agentDir: "/pi" },
    { cwd: root, model: "fake/fake", agentDir: "/pi" },
    { cwd: root, model: "fake/fake", agentDir: "/pi", progress: { every: 60_000 } },
  ]);
  expect(tasks[1]!.prompt).toStartWith("# bdd\n");
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n- 2 TWO\n- 3 three\n");
  const forced = await gg(["apply", "--force", "--verbose"], root, { stdin: "" });
  expect(forced).toMatchObject({ exitCode: 0, stdout: `[]\n\nNo fixes suggested. Specs pass plan.\n[]\n\nLint: 0 changed, 0 rejected, 2 previously passing (ignored).\n⏺ []\n\n${SUMMARY}\n` });
  // The plan, the bdd agent updating the scenarios of the modified item, then generate. spec: cli-plan-plan-1.22
  expect(forced.stderr).toBe("thinking ...\nthinking ...\nthinking ...\n");
  said = "done";
  summarises = false;
});

test("apply, generate and plan tell herdr gg is working, then done, when gg runs in herdr", async () => {
  const root = specsProject();
  said = "[]";
  for (const argv of [["plan"], ["generate"], ["apply"]]) {
    const fake = fakeHerdr();
    await gg(argv, root, { env: fake.env, stdin: "" });
    expect(fake.calls().map((call) => call.replace(/ --seq \d+$/, ""))).toEqual([
      "pane report-agent w1:p1 --source gg --agent gg --state working",
      "pane report-agent w1:p1 --source gg --agent gg --state idle",
    ]);
  }
  const outside = fakeHerdr();
  await gg(["generate"], root, { env: { HERDR_BIN_PATH: outside.env.HERDR_BIN_PATH!, HERDR_PANE_ID: "w1:p1" } });
  expect(outside.calls()).toEqual([]);
  said = "done";
});

test("auth signs in with pi's credentials in the directory named in the environment", async () => {
  const agentDir = tempDir();
  const ran = await gg(["auth"], project(), { env: { PI_CODING_AGENT_DIR: agentDir }, stdin: "" });
  expect(ran.exitCode).toBe(1);
  expect(ran.stdout).toStartWith("Sign in to Anthropic (Claude Pro/Max):\n\n  https://claude.ai/oauth/authorize?");
  expect(ran.stderr).toBe("gg: failed to authenticate: nothing was entered\n");
  const env = { PI_CODING_AGENT_DIR: agentDir, GG_ANTHROPIC_TOKEN_URL: "http://127.0.0.1:1/v1/oauth/token" };
  const elsewhere = await gg(["auth"], project(), { env, stdin: "a-code\n" });
  expect(elsewhere.exitCode).toBe(1);
  expect(elsewhere.stderr).toContain("url=https://platform.claude.com/v1/oauth/token");
  // Nothing listens at port 1: the code was sent there, not to anthropic.
  expect(elsewhere.stderr).toContain("ECONNREFUSED");
});

test("init creates the specs and scaffold the document of a feature", async () => {
  const root = tempDir();
  expect(await gg(["init"], root)).toEqual({ exitCode: 1, stdout: "", stderr: "gg: not a git repository: run `git init` first, then gg init\n" });
  mkdirSync(join(root, ".git"));
  expect(await gg(["init"], root)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe(SPECS);
  expect(readFileSync(join(root, CONFIG_FILE), "utf8")).toBe(CONFIG);
  expect(readFileSync(join(root, "specs/board/board.md"), "utf8")).toBe(BOARD_SPEC);
  expect(await gg(["init"], root)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe(SPECS);
  expect(await gg(["scaffold", "feature", "hello"], root)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  expect(readFileSync(join(root, "specs/hello/hello.md"), "utf8")).toBe(scaffoldContent("hello"));
  expect(await gg(["scaffold", "feature", "feature"], root)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  expect(readFileSync(join(root, "specs/feature/feature.md"), "utf8")).toBe(scaffoldContent("feature"));
  const invalid = await gg(["scaffold", "feature", "a.b"], root);
  expect(invalid).toMatchObject({ exitCode: 1, stdout: "" });
  expect(invalid.stderr).toStartWith('gg: "a.b" is not a name to scaffold');
  expect(await gg(["scaffold", "feature"], root)).toMatchObject({ exitCode: 2, stdout: "" });
  const scaffolds = await gg(["scaffold"], root);
  expect(scaffolds).toMatchObject({ exitCode: 2, stdout: "" });
  expect(scaffolds.stderr).toContain("  feature ");
});

test("plan runs the agent, configured through the environment, and reviews its fixes with --fix", async () => {
  const root = specsProject();
  said = JSON.stringify([{ specFile: "specs/a.md", specNumber: "1", suggestedFix: "- 1 ONE" }]);
  tasks.length = 0;
  const env = { GG_MODEL: "fake/fake", PI_CODING_AGENT_DIR: "/pi" };
  const listed = await gg(["plan"], root, { env, stdin: "y" });
  expect(listed).toMatchObject({ exitCode: 1, stderr: "gg: 1 specs fail plan: run `gg plan --fix` to fix them\n" });
  expect(listed.stdout).not.toContain("Accept?");
  const ran = await gg(["plan", "--fix"], root, { stdin: "y" });
  expect(ran).toMatchObject({ exitCode: 0, stderr: "" });
  expect(ran.stdout).toEndWith("Lint: 1 changed, 0 rejected, 2 previously passing (ignored).\n\n$ gg state ls\n\nspecs/a.md:1  planned\nspecs/a.md:2  planned\nspecs/a.md:3  planned\n\n0 modified, 0 added, 3 planned, 0 removed, 0 applied\n");
  expect(readFileSync(join(root, "specs/a.md"), "utf8")).toBe("- 1 ONE\n- 2 two\n- 3 three\n");
  // The bdd agent adds the scenarios of the items that passed plan. spec: cli-plan-plan-1.22
  expect(tasks).toMatchObject([{ cwd: root, model: "fake/fake", agentDir: "/pi" }, { cwd: root, model: undefined, agentDir: undefined }, { cwd: root, model: undefined, agentDir: undefined }]);
  expect(tasks[2]!.prompt).toStartWith("# bdd\n");
  const verbose = await gg(["plan", "--fix", "--verbose"], root, { stdin: "n" });
  expect(verbose.stdout).toStartWith(`${said}\n`);
  expect(verbose.stderr).toBe("thinking ...\n");
  said = "done";
});

test("state add, rm and ls manage the lockfile", async () => {
  const root = specsProject();
  expect(await gg(["state", "add", "specs/a.md", "1"], root)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  const drifted = "\nspecs/a.md:1  planned\nspecs/a.md:2  added\nspecs/a.md:3  added\n";
  const summary = "\n0 modified, 2 added, 1 planned, 0 removed, 0 applied\n";
  expect(await gg(["state", "ls"], root)).toEqual({ exitCode: 0, stdout: `${drifted}${summary}`, stderr: "" });
  expect(await gg(["state", "add", "specs/a.md", "1", "--applied"], root)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  const listed = "\nspecs/a.md:2  added\nspecs/a.md:3  added\n";
  const applied = "\n0 modified, 2 added, 0 planned, 0 removed, 1 applied\n";
  expect(await gg(["state", "ls"], root)).toEqual({ exitCode: 0, stdout: `${listed}${applied}`, stderr: "" });
  const all = `${listed}\nspecs/a.md:1  applied\n${applied}`;
  expect(await gg(["state", "ls", "--all"], root)).toEqual({ exitCode: 0, stdout: all, stderr: "" });
  expect(await gg(["state", "add", "specs/a.md", "4"], root)).toEqual({ exitCode: 1, stdout: "", stderr: "gg: specs/a.md 4 is not in the specs\n" });
  expect(await gg(["state", "rm", "specs/a.md", "1"], root)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  expect(await gg(["state", "rm", "specs/a.md", "1"], root)).toEqual({ exitCode: 1, stdout: "", stderr: "gg: specs/a.md 1 is not in specs.lock\n" });
});

test("a state command or a hook has to be named, with its arguments", async () => {
  const state = await gg(["state"]);
  expect(state).toMatchObject({ exitCode: 2, stdout: "" });
  for (const command of ["add", "rm", "ls"]) {
    expect(state.stderr).toContain(`  ${command} `);
  }
  expect(await gg(["state", "add", "specs/a.md"])).toMatchObject({ exitCode: 2, stdout: "" });
  const hook = await gg(["hook"]);
  expect(hook).toMatchObject({ exitCode: 2, stdout: "" });
  expect(hook.stderr).toContain("prevent-writes");
  expect(hook.stderr).toContain("plan-output");
});

test("the hooks block what claude may not do, and say why", async () => {
  const root = project();
  const write = (path: string) => JSON.stringify({ tool_input: { file_path: path } });
  const env = { CLAUDE_PROJECT_DIR: root };
  const blocked = await gg(["hook", "prevent-writes"], root, { env, stdin: write("specs/a.md") });
  expect(blocked).toEqual({ exitCode: 2, stdout: "", stderr: "specs/ is protected: claude may not write to it\n" });
  const allowed = await gg(["hook", "prevent-writes"], root, { env, stdin: write("package.json") });
  expect(allowed).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  const stop = (message: string) => JSON.stringify({ last_assistant_message: message });
  const invalid = await gg(["hook", "plan-output"], root, { stdin: stop("PASS") });
  expect(invalid).toMatchObject({ exitCode: 2, stdout: "" });
  expect(invalid.stderr).toContain("- output is not json");
  expect(await gg(["hook", "plan-output"], root, { stdin: stop("[]") })).toEqual({ exitCode: 0, stdout: "", stderr: "" });
});

// spec: cli-test-test-1.12, cli-test-test-1.13
test("test runs the suites its flags name, or every suite, grading the evals with the agent", async () => {
  const root = project("eval: make eval\n");
  mkdirSync(join(root, "specs"), { recursive: true });
  writeFileSync(join(root, "specs/a.md"), "## 2. evals\n- 2.1 does a\n");
  said = "passed";
  ran.length = 0;
  const all = await gg(["test"], root);
  expect(all).toMatchObject({ exitCode: 0, stderr: "" });
  expect(all.stdout).toEndWith("Test: success. 3 of 3 suites passed, 2 tests passed, 0 failed.\n");
  expect(ran.map((line) => line.split(" ").slice(0, 2).join(" "))).toEqual(["bun test", "cucumber --format", "sh -c"]);
  ran.length = 0;
  const some = await gg(["test", "--evals", "--unit"], root);
  expect(some.stdout).toEndWith("Test: success. 2 of 2 suites passed, 2 tests passed, 0 failed.\n");
  expect(ran).toEqual(["bun test", "sh -c make eval"]);
  said = "done";
  ran.length = 0;
  await gg(["test", "--bdd"]);
  expect(ran.map((line) => line.split(" ").slice(0, 2).join(" "))).toEqual(["cucumber --format"]);
  expect(await gg(["test", "--evals-full-suite"])).toMatchObject({ exitCode: 2, stdout: "" });
});

test("test --spec runs only that spec's tests of the suites its flags name", async () => {
  const root = project("eval: make eval\n");
  mkdirSync(join(root, "specs/gg"), { recursive: true });
  writeFileSync(join(root, "specs/gg/lint.md"), "- 1.1 lints\n\n## 2. evals\n- 2.1 lints a\n");
  writeFileSync(join(root, "specs/gg/plan.md"), "## 2. evals\n- 2.1 plans a\n");
  said = "passed";
  ran.length = 0;
  const evals = await gg(["test", "--evals", "--spec", "specs/gg/lint.md"], root);
  said = "done";
  expect(evals).toMatchObject({ exitCode: 0, stderr: "" });
  expect(ran).toEqual(["sh -c make eval"]);
  expect(evals.stdout).toContain("gg-lint-2.1 lints a passed");
  const untyped = await gg(["test", "--spec", "specs/gg/lint.md"], root);
  expect(untyped).toMatchObject({ exitCode: 1, stdout: "" });
  expect(untyped.stderr).toStartWith("gg: --spec runs only that spec's tests of a test type");
  const missing = await gg(["test", "--bdd", "--spec", "specs/nope.md"], root);
  expect(missing).toMatchObject({ exitCode: 1, stdout: "" });
  expect(missing.stderr).toContain("specs/nope.md is not a spec file of the project");
});

test("every command but init and help refuses to run outside a gg project", async () => {
  const outside = tempDir();
  const refusal = `gg: no .gg.yaml found in ${outside} or its parents: run \`gg init\` to start a gg project, or run gg in one\n`;
  const commands = [["apply"], ["auth"], ["generate"], ["plan"], ["scaffold", "feature", "a"], ["state", "ls"], ["state", "add", "specs/a.md", "1"], ["test"], ["hook", "plan-output"]];
  for (const argv of commands) {
    expect(await gg(argv, outside, { stdin: "" })).toEqual({ exitCode: 1, stdout: "", stderr: refusal });
  }
  expect(readdirSync(outside)).toEqual([]);
  mkdirSync(join(outside, ".git"));
  const help = await gg(["state", "ls", "--help"], outside);
  expect(help).toMatchObject({ exitCode: 0, stderr: "" });
  expect(help.stdout).toContain("Usage:");
  expect(await gg(["state"], outside)).toMatchObject({ exitCode: 2, stdout: "" });
  expect(await gg(["nope"], outside)).toMatchObject({ exitCode: 2, stdout: "" });
  expect(await gg(["init"], outside)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  const under = join(outside, "a/b");
  mkdirSync(under, { recursive: true });
  expect(await gg(["state", "ls"], under)).toMatchObject({ exitCode: 0, stderr: "" });
});

test("the agent thinks with the model of .gg.yaml, unless the environment names one", async () => {
  tasks.length = 0;
  const root = project("model: fake/fake\n");
  expect(await gg(["generate"], root)).toEqual({ exitCode: 0, stdout: "⏺ done\n", stderr: "" });
  expect(await gg(["generate"], root, { env: { GG_MODEL: "env/model" } })).toEqual({ exitCode: 0, stdout: "⏺ done\n", stderr: "" });
  said = "[]";
  expect(await gg(["plan"], root, { env: { GG_MODEL: "" } })).toMatchObject({ exitCode: 0 });
  summarises = true;
  expect(await gg(["apply"], root, { stdin: "" })).toMatchObject({ exitCode: 0 });
  summarises = false;
  said = "done";
  expect(tasks.map((task) => task.model)).toEqual(["fake/fake", "env/model", "fake/fake", "fake/fake"]);
});

test("a command that thinks with a model fails when .gg.yaml cannot be read", async () => {
  const root = project("model: [nope\n");
  tasks.length = 0;
  for (const argv of [["apply"], ["generate"], ["plan"]]) {
    const failed = await gg(argv, root, { stdin: "" });
    expect(failed).toMatchObject({ exitCode: 1, stdout: "" });
    expect(failed.stderr).toStartWith(`gg: cannot read ${join(root, ".gg.yaml")}: `);
  }
  expect(tasks).toEqual([]);
  expect(await gg(["state", "ls"], root)).toMatchObject({ exitCode: 0, stderr: "" });
});

test("the agent thinks as hard as .gg.yaml says", async () => {
  tasks.length = 0;
  const root = project("thinking: low\n");
  expect(await gg(["generate"], root, { env: { GG_MODEL: "fake/fake" } })).toEqual({ exitCode: 0, stdout: "⏺ done\n", stderr: "" });
  said = "[]";
  expect(await gg(["plan"], root)).toMatchObject({ exitCode: 0 });
  summarises = true;
  expect(await gg(["apply"], root, { stdin: "" })).toMatchObject({ exitCode: 0 });
  summarises = false;
  said = "done";
  expect(tasks.map((task) => task.thinking)).toEqual(["low", "low", "low"]);
  tasks.length = 0;
  expect(await gg(["generate"], project())).toMatchObject({ exitCode: 0 });
  expect(tasks.map((task) => task.thinking)).toEqual([undefined]);
});

test("auth and the commands that think with a model refuse an inference provider gg does not support", async () => {
  const root = project("provider: openai\n");
  tasks.length = 0;
  for (const argv of [["auth"], ["apply"], ["generate"], ["plan"]]) {
    expect(await gg(argv, root, { stdin: "", env: { PI_CODING_AGENT_DIR: tempDir() } })).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: `gg: cannot read ${join(root, ".gg.yaml")}: the inference provider openai is not supported: only anthropic (oauth) is\n`,
    });
  }
  expect(tasks).toEqual([]);
});
