import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { captureExecute } from "crustjs/testing";

import { tempDir } from "../../tests/unit/helpers";
import type { Agent, Task } from "../agent/agent";
import { SPECS, SPECS_FILE } from "../init/init";
import { scaffoldContent } from "../scaffold/scaffold";
import { cli } from "./cli";

const tasks: Task[] = [];
/** What the agent says: "done", unless a test says otherwise. */
let said = "done";
/** An agent that only says what `said` holds. */
const agent: Agent = async (task, watcher) => {
  tasks.push(task);
  watcher.thinking();
  watcher.says(said);
  return { failure: undefined, output: said };
};

/** Runs gg in the project directory `cwd`, configured by `env`, with `stdin`. */
function gg(argv: string[], cwd = tempDir(), options: { env?: Record<string, string>; stdin?: string } = {}) {
  return captureExecute(cli(agent), argv, { cwd, env: options.env ?? {}, stdin: options.stdin });
}

/** A project directory whose specs hold three items. */
function specsProject(): string {
  const root = tempDir();
  mkdirSync(join(root, "specs"));
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n- 2 two\n- 3 three\n");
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
  const env = { GG_MODEL: "fake/fake", PI_CODING_AGENT_DIR: "/pi" };
  expect(await gg(["generate", "--force", "--verbose"], root, { env })).toEqual({ exitCode: 0, stdout: "⏺ done\n", stderr: "thinking ...\n" });
  expect(tasks[1]).toMatchObject({ cwd: root, model: "fake/fake", agentDir: "/pi" });
});

test("apply lints with --fix and then generates, configured through the environment", async () => {
  const root = specsProject();
  said = "[]";
  tasks.length = 0;
  const env = { GG_MODEL: "fake/fake", PI_CODING_AGENT_DIR: "/pi" };
  const ran = await gg(["apply"], root, { env, stdin: "" });
  expect(ran).toMatchObject({ exitCode: 0, stderr: "" });
  expect(ran.stdout).toEndWith("Lint: 0 changed, 0 rejected, 0 previously passing (ignored).\n⏺ []\n");
  expect(tasks).toMatchObject([
    { cwd: root, model: "fake/fake", agentDir: "/pi" },
    { cwd: root, model: "fake/fake", agentDir: "/pi" },
  ]);
  said = "done";
});

test("auth signs in with pi's credentials in the directory named in the environment", async () => {
  const agentDir = tempDir();
  const ran = await gg(["auth"], tempDir(), { env: { PI_CODING_AGENT_DIR: agentDir }, stdin: "" });
  expect(ran.exitCode).toBe(1);
  expect(ran.stdout).toStartWith("Sign in to Anthropic (Claude Pro/Max):\n\n  https://claude.ai/oauth/authorize?");
  expect(ran.stderr).toBe("gg: failed to authenticate: nothing was entered\n");
});

test("init creates the specs and scaffold the document of a feature", async () => {
  const root = tempDir();
  expect(await gg(["init"], root)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe(SPECS);
  expect(await gg(["init"], root)).toEqual({ exitCode: 1, stdout: "", stderr: "gg: specs/specs.md already exists\n" });
  expect(await gg(["scaffold", "hello"], root)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  expect(readFileSync(join(root, "specs/hello.md"), "utf8")).toBe(scaffoldContent("hello"));
  expect(await gg(["scaffold", "feature"], root)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  expect(readFileSync(join(root, "specs/feature.md"), "utf8")).toBe(scaffoldContent("feature"));
  const invalid = await gg(["scaffold", "a.b"], root);
  expect(invalid).toMatchObject({ exitCode: 1, stdout: "" });
  expect(invalid.stderr).toStartWith('gg: "a.b" is not a name to scaffold');
  expect(await gg(["scaffold"], root)).toMatchObject({ exitCode: 2, stdout: "" });
});

test("lint runs the agent, configured through the environment, and reviews its fixes with --fix", async () => {
  const root = specsProject();
  said = JSON.stringify([{ specFile: "specs/a.md", specNumber: "1", suggestedFix: "- 1 ONE" }]);
  tasks.length = 0;
  const env = { GG_MODEL: "fake/fake", PI_CODING_AGENT_DIR: "/pi" };
  const listed = await gg(["lint"], root, { env, stdin: "y" });
  expect(listed).toMatchObject({ exitCode: 1, stderr: "gg: 1 specs fail lint: run `gg lint --fix` to fix them\n" });
  expect(listed.stdout).not.toContain("Accept?");
  const ran = await gg(["lint", "--fix"], root, { stdin: "y" });
  expect(ran).toMatchObject({ exitCode: 0, stderr: "" });
  expect(ran.stdout).toEndWith("Lint: 1 changed, 0 rejected, 2 previously passing (ignored).\n");
  expect(readFileSync(join(root, "specs/a.md"), "utf8")).toBe("- 1 ONE\n- 2 two\n- 3 three\n");
  expect(tasks).toMatchObject([{ cwd: root, model: "fake/fake", agentDir: "/pi" }, { cwd: root, model: undefined, agentDir: undefined }]);
  const verbose = await gg(["lint", "--fix", "--verbose"], root, { stdin: "n" });
  expect(verbose.stdout).toStartWith(`${said}\n`);
  expect(verbose.stderr).toBe("thinking ...\n");
  said = "done";
});

test("state add, rm and show manage the lockfile", async () => {
  const root = specsProject();
  expect(await gg(["state", "add", "specs/a.md", "1"], root)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  const drifted = "SPEC FILE   NUMBER  STATE\nspecs/a.md  2       added\nspecs/a.md  3       added\n";
  const summary = "\n0 modified, 2 added, 1 unchanged\n";
  expect(await gg(["state", "show"], root)).toEqual({ exitCode: 0, stdout: `${drifted}${summary}`, stderr: "" });
  const all = `${drifted}\nspecs/a.md  1       unchanged\n${summary}`;
  expect(await gg(["state", "show", "--all"], root)).toEqual({ exitCode: 0, stdout: all, stderr: "" });
  expect(await gg(["state", "add", "specs/a.md", "4"], root)).toEqual({ exitCode: 1, stdout: "", stderr: "gg: specs/a.md 4 is not in the specs\n" });
  expect(await gg(["state", "rm", "specs/a.md", "1"], root)).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  expect(await gg(["state", "rm", "specs/a.md", "1"], root)).toEqual({ exitCode: 1, stdout: "", stderr: "gg: specs/a.md 1 is not in specs.lock\n" });
});

test("a state command or a hook has to be named, with its arguments", async () => {
  const state = await gg(["state"]);
  expect(state).toMatchObject({ exitCode: 2, stdout: "" });
  for (const command of ["add", "rm", "show"]) {
    expect(state.stderr).toContain(`  ${command} `);
  }
  expect(await gg(["state", "add", "specs/a.md"])).toMatchObject({ exitCode: 2, stdout: "" });
  const hook = await gg(["hook"]);
  expect(hook).toMatchObject({ exitCode: 2, stdout: "" });
  expect(hook.stderr).toContain("prevent-writes");
  expect(hook.stderr).toContain("lint-output");
});

test("skill outputs the cli as a skill, without its hidden commands", async () => {
  const { exitCode, stdout, stderr } = await gg(["skill"]);
  expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: "" });
  expect(stdout).toStartWith("---\nname: gg\ndescription: spec driven development tool. ");
  expect(stdout).toContain("\n### `gg state add <spec-file> <spec-number>`\n");
  expect(stdout).not.toContain("hook");
});

test("the hooks block what claude may not do, and say why", async () => {
  const root = tempDir();
  const write = (path: string) => JSON.stringify({ tool_input: { file_path: path } });
  const env = { CLAUDE_PROJECT_DIR: root };
  const blocked = await gg(["hook", "prevent-writes"], root, { env, stdin: write("specs/a.md") });
  expect(blocked).toEqual({ exitCode: 2, stdout: "", stderr: "specs/ is protected: claude may not write to it\n" });
  const allowed = await gg(["hook", "prevent-writes"], root, { env, stdin: write("package.json") });
  expect(allowed).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  const stop = (message: string) => JSON.stringify({ last_assistant_message: message });
  const invalid = await gg(["hook", "lint-output"], root, { stdin: stop("PASS") });
  expect(invalid).toMatchObject({ exitCode: 2, stdout: "" });
  expect(invalid.stderr).toContain("- output is not json");
  expect(await gg(["hook", "lint-output"], root, { stdin: stop("[]") })).toEqual({ exitCode: 0, stdout: "", stderr: "" });
});
