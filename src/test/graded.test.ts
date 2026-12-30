import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Agent, Task } from "../agent/agent";
import { tempDir } from "../../tests/unit/helpers";
import {
  DECLINED,
  EVAL_ITEM_ENV,
  EVAL_SPEC_ENV,
  evalPrompts,
  grade,
  gradePrompt,
  type Grader,
  NO_EVAL_COMMAND,
  type Runner,
  runGraded,
  specEvals,
  specName,
  TOKEN_LIMIT,
  tokensUsed,
  verdict,
  verdictRejects,
} from "./graded";
import type { Ran, Run } from "./run";

/** Writes `files` in the project `root`. */
function files(root: string, written: Record<string, string>): void {
  for (const [path, content] of Object.entries(written)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

const LINT = "# lint\n\n## 1. requirements\n- 1.1 lints a spec\n\n## 2. evals\n- 2.1 lints a spec with no issues # stubbed\n- 2.2. lints a spec with a typo\n  - 2.2.1 says where\n\n## 3. options\n- 3.1 --fix fixes a spec\n";
const PLAN = "# plan\n\n## 1. requirements\n- 1.1 plans a spec\n\n## 2. evals\n- 2.1 plans a spec with no issues\n";

/** An eval item, as specEvals finds it. */
function item(file: string, number: string, description: string, stubbed = false) {
  return { file, number, id: `${specName(file)}-${number}`, description, stubbed };
}

// spec: cli-test-test-1.9, cli-test-test-1.16, cli-test-test-1.18
test("specEvals finds each item of every spec file's evals section, named by spec and number, and nothing outside it", () => {
  const root = tempDir();
  files(root, { "specs/gg/lint.md": LINT, "specs/gg/plan/plan.md": PLAN, "specs/specs.md": "# specs\n\n## 1. requirements\n- 1.1 written in typescript\n" });
  expect(specEvals(root)).toEqual([
    item("specs/gg/lint.md", "2.1", "lints a spec with no issues", true),
    item("specs/gg/lint.md", "2.2", "lints a spec with a typo"),
    item("specs/gg/lint.md", "2.2.1", "says where"),
    item("specs/gg/plan/plan.md", "2.1", "plans a spec with no issues"),
  ]);
  expect(specEvals(root)[3]?.id).toBe("gg-plan-plan-2.1");
  expect(specEvals(root, "specs/gg/plan/plan.md")).toEqual([item("specs/gg/plan/plan.md", "2.1", "plans a spec with no issues")]);
  expect(specEvals(root, "specs/gone.md")).toEqual([]);
  expect(specEvals(tempDir())).toEqual([]);
});

// spec: cli-test-test-1.20
test("evalPrompts reads the prompt each eval of the evals data gives the item it names, the first that names it winning", () => {
  const root = tempDir();
  const skill = (evals: unknown) => JSON.stringify({ skill_name: "a", evals });
  files(root, {
    "src/a/skill/evals/evals.json": skill([{ id: 1, spec: "gg-lint-2.1", prompt: "lint it" }, { id: 2, prompt: "no spec" }, null, { spec: "gg-lint-2.2" }]),
    "src/b/skill/evals/evals.json": skill([{ spec: "gg-lint-2.1", prompt: "not first" }, { spec: "gg-plan-2.1", prompt: "plan it" }]),
    "src/c/evals/evals.json": "not json",
    "src/d/evals/evals.json": JSON.stringify({ evals: "none" }),
    "src/e/evals.json": skill([{ spec: "gg-e-2.1", prompt: "not in an evals folder" }]),
    "node_modules/x/evals/evals.json": skill([{ spec: "gg-x-2.1", prompt: "a package's" }]),
  });
  expect([...evalPrompts(root)]).toEqual([
    ["gg-lint-2.1", "lint it"],
    ["gg-plan-2.1", "plan it"],
  ]);
  expect(evalPrompts(join(root, "gone")).size).toBe(0);
});

// spec: cli-test-test-1.12
test("verdict reads the grader's last line: passed, or failed with why", () => {
  expect(verdict("it shows it\npassed")).toEqual({ passed: true });
  expect(verdict("`Passed.`")).toEqual({ passed: true });
  expect(verdict("no\nfailed: the reply misses the typo\n")).toEqual({ passed: false, why: "the reply misses the typo" });
  expect(verdict("failed")).toEqual({ passed: false });
  expect(verdict("I think it passed")).toBeUndefined();
  expect(verdict("")).toBeUndefined();
  expect(verdictRejects("passed")).toBeUndefined();
  expect(verdictRejects("maybe")).toContain("`failed: <why");
});

// spec: cli-test-test-1.11, cli-test-test-1.22
test("the grader sees the eval item, the prompt and everything its run wrote, in full", () => {
  const long = "call ".repeat(10_000);
  const prompt = gradePrompt(item("specs/a.md", "2.1", "does a"), "do a", "make eval", { code: 0, stdout: `${long}reply`, stderr: "result" });
  expect(prompt).toContain("Eval: a-2.1 does a");
  expect(prompt).toContain("item 2.1 of the evals section of specs/a.md");
  expect(prompt).toContain("<prompt>\ndo a\n</prompt>");
  expect(prompt).toContain("check it against the item, not the prompt");
  expect(prompt).toContain("`make eval`");
  expect(prompt).toContain("exited with 0");
  expect(prompt).toContain(`<stdout>\n${long}reply\n</stdout>`);
  expect(prompt).toContain("<stderr>\nresult\n</stderr>");
  expect(gradePrompt(item("a.md", "1", "b"), "b", "x", { code: null, stdout: "", stderr: "" })).toContain("could not be run");
});

// spec: config-config-3.4, cli-test-test-1.15
test("tokensUsed reads the last `tokens: <n>` line the eval command wrote", () => {
  expect(tokensUsed({ code: 0, stdout: "tokens: 5\n", stderr: "x\ntokens: 12\n" })).toBe(12);
  expect(tokensUsed({ code: 0, stdout: "used tokens: 5\n", stderr: "" })).toBeUndefined();
});

/** An agent that ends each task as `ends` says, keeping the tasks. */
function fakeAgent(ends: (task: Task) => { failure?: string; output?: string }): Agent & { tasks: Task[] } {
  const tasks: Task[] = [];
  const agent: Agent = async (task, watcher) => {
    tasks.push(task);
    watcher.thinking();
    watcher.tool("read", {});
    watcher.says("grading");
    const { failure, output = "" } = ends(task);
    return { failure, output };
  };
  return Object.assign(agent, { tasks });
}

// spec: cli-test-test-1.12
test("grade asks the agent to grade the run, with the configured model, and reads its verdict", async () => {
  const agent = fakeAgent(() => ({ output: "failed: it missed" }));
  const found = item("specs/a.md", "2.1", "does a");
  const ran: Ran = { code: 0, stdout: "out", stderr: "" };
  expect(await grade("/p", found, "does a", "make eval", ran, { agent, model: undefined, agentDir: "/pi" }, { model: "a/b", thinking: "low" })).toEqual({ passed: false, why: "it missed" });
  expect(agent.tasks[0]).toMatchObject({ cwd: "/p", model: "a/b", thinking: "low", agentDir: "/pi" });
  expect(agent.tasks[0]?.check?.("passed")).toBeUndefined();
  expect(await grade("/p", found, "does a", "make eval", ran, { agent, model: "c/d", agentDir: undefined }, {})).toEqual({ passed: false, why: "it missed" });
  expect(agent.tasks[1]?.model).toBe("c/d");
  expect(agent.tasks[1]).not.toHaveProperty("thinking");
  const failing = fakeAgent(() => ({ failure: "no model" }));
  expect(await grade("/p", found, "does a", "x", ran, { agent: failing, model: undefined, agentDir: undefined }, {})).toEqual({ passed: false, why: "it could not be graded: no model" });
  const vague = fakeAgent(() => ({ output: "hmm" }));
  expect(await grade("/p", found, "does a", "x", ran, { agent: vague, model: undefined, agentDir: undefined }, {})).toEqual({ passed: false, why: "the grader gave no verdict" });
});

/** A runner whose eval command replies to each prompt as `replies` says, keeping the prompts and what it was told. */
function fakeRunner(replies: Record<string, Partial<Ran>>, parallel?: number): Runner & { said: string[]; prompts: string[]; calls: string[]; told: string[] } {
  const said: string[] = [];
  const prompts: string[] = [];
  const calls: string[] = [];
  const told: string[] = [];
  const run: Run = async (command, args, _cwd, _onStdout, env, input) => {
    calls.push(`${command} ${args.join(" ")} ${env?.TMPDIR}`);
    told.push(`${env?.[EVAL_SPEC_ENV]} ${env?.[EVAL_ITEM_ENV]}`);
    prompts.push(input ?? "");
    // The evals end in the reverse of the order they start in.
    await Bun.sleep(10 * (5 - prompts.length));
    return { code: 0, stdout: "", stderr: "", ...replies[input ?? ""] };
  };
  return { run, say: (text) => said.push(text), now: () => 0, since: () => "0.0s", env: { TMPDIR: "/t" }, parallel, said, prompts, calls, told };
}

// spec: cli-test-test-1.9, cli-test-test-1.10, cli-test-test-1.12, cli-test-test-1.14, cli-test-test-1.16, cli-test-test-1.21
test("runGraded runs each eval with the eval command, in parallel, grades it, and lists each that failed by its id with why", async () => {
  const root = tempDir();
  files(root, { "specs/gg/lint.md": "# lint\n\n## 2. evals\n- 2.1 lints a spec with a typo\n- 2.2 lints a spec\n", "specs/gg/plan/plan.md": PLAN });
  const runner = fakeRunner({ "lints a spec with a typo": { stdout: "no issues" }, "plans a spec with no issues": { stdout: "nothing planned" } });
  const why: Record<string, string> = { "lints a spec with a typo": "failed: the reply misses the typo", "plans a spec with no issues": "failed: the reply plans nothing" };
  const agent = fakeAgent((task) => ({ output: Object.entries(why).find(([graded]) => task.prompt.includes(` ${graded}\n`))?.[1] ?? "passed" }));
  const grader: Grader = { agent, model: undefined, agentDir: undefined };
  const result = await runGraded(root, "make eval", {}, runner, grader);
  expect(runner.prompts).toEqual(["lints a spec with a typo", "lints a spec", "plans a spec with no issues"]);
  expect(runner.calls[0]).toBe("sh -c make eval /t");
  expect(runner.told).toEqual(["specs/gg/lint.md gg-lint-2.1", "specs/gg/lint.md gg-lint-2.2", "specs/gg/plan/plan.md gg-plan-plan-2.1"]);
  expect(runner.said).toEqual([
    "running 3 evals",
    "gg-lint-2.1 lints a spec with a typo failed (0.0s)",
    "gg-lint-2.2 lints a spec passed (0.0s)",
    "gg-plan-plan-2.1 plans a spec with no issues failed (0.0s)",
  ]);
  expect(result).toEqual({
    suite: "evals",
    passed: 1,
    failed: 2,
    failures: ["gg-lint-2.1 lints a spec with a typo\n    why: the reply misses the typo", "gg-plan-plan-2.1 plans a spec with no issues\n    why: the reply plans nothing"],
    stubbed: [],
  });
  const failedAll = await runGraded(root, "make eval", {}, fakeRunner({}, 1), { ...grader, agent: fakeAgent(() => ({ output: "failed" })) }, "specs/gg/plan/plan.md");
  expect(failedAll.failures).toEqual(["gg-plan-plan-2.1 plans a spec with no issues"]);
  const ungraded = await runGraded(root, "make eval", {}, fakeRunner({}), undefined, "specs/gg/plan/plan.md");
  expect(ungraded.failures).toEqual(["gg-plan-plan-2.1 plans a spec with no issues\n    why: gg has no agent to grade it with"]);
});

// spec: cli-test-test-1.14
test("runGraded runs as many evals at once as it may", async () => {
  const root = tempDir();
  files(root, { "specs/a.md": "## 2. evals\n- 2.1 a\n- 2.2 b\n- 2.3 c\n" });
  let running = 0;
  let most = 0;
  const run: Run = async () => {
    most = Math.max(most, ++running);
    await Bun.sleep(10);
    running--;
    return { code: 0, stdout: "", stderr: "" };
  };
  const grader: Grader = { agent: fakeAgent(() => ({ output: "passed" })), model: undefined, agentDir: undefined };
  const runner = { ...fakeRunner({}), run };
  expect((await runGraded(root, "e", {}, runner, grader)).passed).toBe(3);
  expect(most).toBe(3);
  most = 0;
  await runGraded(root, "e", {}, { ...runner, parallel: 2 }, grader);
  expect(most).toBe(2);
});

// spec: cli-test-test-1.15, cli-test-test-1.17, cli-test-test-1.18, cli-test-test-1.20, cli-test-test-1.22
test("runGraded skips what the eval command declines, fails what goes over the token limit, warns of marked items and runs the prompts the evals data gives", async () => {
  const root = tempDir();
  files(root, {
    "specs/gg/lint.md": "## 2. evals\n- 2.1 lints a spec # stubbed\n- 2.2 lints a disabled skill\n- 2.3 lints a long spec\n- 2.4 lints a short spec\n",
    "src/lint/skill/evals/evals.json": JSON.stringify({ evals: [{ spec: "gg-lint-2.1", prompt: "lint specs/gg/lint.md" }] }),
  });
  const runner = fakeRunner({
    "lint specs/gg/lint.md": { stdout: "no issues" },
    "lints a disabled skill": { code: DECLINED },
    "lints a long spec": { stderr: `tokens: ${TOKEN_LIMIT + 1}\n` },
    "lints a short spec": { stderr: `tokens: ${TOKEN_LIMIT}\n` },
  });
  const agent = fakeAgent(() => ({ output: "passed" }));
  const result = await runGraded(root, "make eval", {}, runner, { agent, model: undefined, agentDir: undefined });
  expect(runner.prompts).toEqual(["lint specs/gg/lint.md", "lints a disabled skill", "lints a long spec", "lints a short spec"]);
  expect(agent.tasks.map((task) => /^Eval: (\S+)/m.exec(task.prompt)?.[1])).toEqual(["gg-lint-2.4", "gg-lint-2.1"]);
  expect(agent.tasks[1]?.prompt).toContain("Eval: gg-lint-2.1 lints a spec\n");
  expect(runner.said).toEqual([
    "running 4 evals",
    "gg-lint-2.1 lints a spec passed (0.0s)",
    "gg-lint-2.2 lints a disabled skill skipped (0.0s)",
    "gg-lint-2.3 lints a long spec failed (0.0s)",
    "gg-lint-2.4 lints a short spec passed (0.0s)",
  ]);
  expect(result).toEqual({
    suite: "evals",
    passed: 2,
    failed: 1,
    failures: [`gg-lint-2.3 lints a long spec\n    why: it used ${TOKEN_LIMIT + 1} tokens, more than the limit of ${TOKEN_LIMIT} tokens`],
    stubbed: ["gg-lint-2.1 lints a spec"],
  });
});

// spec: cli-test-test-1.19
test("runGraded fails, saying so, when there are eval items and no eval command, and passes with no items", async () => {
  const root = tempDir();
  files(root, { "specs/a.md": "## 2. evals\n- 2.1 a\n" });
  const runner = fakeRunner({});
  const agent = fakeAgent(() => ({ output: "passed" }));
  expect(await runGraded(root, undefined, {}, runner, { agent, model: undefined, agentDir: undefined })).toEqual({ suite: "evals", passed: 0, failed: 0, failures: [NO_EVAL_COMMAND], stubbed: [] });
  expect(NO_EVAL_COMMAND).toContain("no eval command");
  expect(runner.prompts).toEqual([]);
  expect(agent.tasks).toEqual([]);
  expect(await runGraded(tempDir(), undefined, {}, runner, undefined)).toEqual({ suite: "evals", passed: 0, failed: 0, failures: [], stubbed: [] });
  expect(runner.said).toEqual(["running 1 evals", "running 0 evals"]);
});
