import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Agent, Task } from "../agent/agent";
import { DEFAULT_EVAL_TOKENS } from "../config/config";
import { tempDir } from "../../tests/unit/helpers";
import { EVALS_DATA, NO_REASON, evalPrompts, grade, gradePrompt, type Grader, type Runner, runEval, runGraded, readEvalsData, specEvals, specName, verdict, verdictRejects } from "./graded";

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
test("evalPrompts reads the prompt each eval of tests/evals/evals.json gives the item it names, the first that names it winning", () => {
  const root = tempDir();
  files(root, {
    "tests/evals/evals.json": JSON.stringify({
      skill_name: "a",
      evals: [{ id: 1, spec: "gg-lint-2.1", prompt: "lint it" }, { id: 2, prompt: "no spec" }, null, { spec: "gg-lint-2.2" }, { spec: "gg-lint-2.1", prompt: "not first" }, { spec: "gg-plan-2.1", prompt: "plan it" }],
    }),
    "src/a/skill/evals/evals.json": JSON.stringify({ evals: [{ spec: "gg-a-2.1", prompt: "not the evals data" }] }),
  });
  expect([...evalPrompts(root)]).toEqual([
    ["gg-lint-2.1", "lint it"],
    ["gg-plan-2.1", "plan it"],
  ]);
  expect(readEvalsData(root).data.skill_name).toBe("a");
  expect(evalPrompts(join(root, "gone")).size).toBe(0);
});

// spec: cli-test-test-1.20
test("evalPrompts gives no prompts from evals data gg cannot read", () => {
  for (const content of ["not json", JSON.stringify({ evals: "none" }), "[]", "null"]) {
    const root = tempDir();
    files(root, { [EVALS_DATA]: content });
    expect(evalPrompts(root).size).toBe(0);
  }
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
test("the grader sees the eval item, the prompt and every call, result and reply of the run, in full", () => {
  const long = "call ".repeat(10_000);
  const ran = { transcript: [`call bash {"command":"ls"}`, `result of bash: ${long}`, "reply: done"], failure: undefined, tokens: 1 };
  const prompt = gradePrompt(item("specs/a.md", "2.1", "does a"), "do a", ran);
  expect(prompt).toStartWith("Grade an eval of the project");
  expect(prompt).toContain("Eval: a-2.1 does a");
  expect(prompt).toContain("item 2.1 of the evals section of specs/a.md");
  expect(prompt).toContain("<prompt>\ndo a\n</prompt>");
  expect(prompt).toContain("check it against the item, not the prompt");
  expect(prompt).toContain("ran to its end");
  expect(prompt).toContain(`<run>\ncall bash {"command":"ls"}\nresult of bash: ${long}\nreply: done\n</run>`);
  expect(gradePrompt(item("a.md", "1", "b"), "b", { transcript: [], failure: "no model", tokens: 0 })).toContain("failed: no model");
});

/** An agent that ends each task as `ends` says, keeping the tasks; it runs `ls`, then says what it was asked. */
function fakeAgent(ends: (task: Task) => { failure?: string; output?: string; tokens?: number }): Agent & { tasks: Task[] } {
  const tasks: Task[] = [];
  const agent: Agent = async (task, watcher) => {
    tasks.push(task);
    watcher.thinking();
    watcher.tool("bash", { command: "ls" });
    watcher.result?.("bash", "a.md");
    watcher.says(`asked: ${task.prompt.split("\n")[0]}`);
    // The evals end in the reverse of the order they start in.
    await Bun.sleep(task.prompt.startsWith("Grade") ? 0 : 10 * (5 - tasks.length));
    const { failure, output = "", tokens } = ends(task);
    return { failure, output, tokens };
  };
  return Object.assign(agent, { tasks });
}

const RAN = { transcript: ["reply: out"], failure: undefined, tokens: 1 };

// spec: cli-test-test-1.12
test("grade asks the agent to grade the run, with the configured model, and reads its verdict", async () => {
  const agent = fakeAgent(() => ({ output: "failed: it missed" }));
  const found = item("specs/a.md", "2.1", "does a");
  expect(await grade("/p", found, "does a", RAN, { agent, model: undefined, agentDir: "/pi" }, { model: "a/b", thinking: "low" })).toEqual({ passed: false, why: "it missed" });
  expect(agent.tasks[0]).toMatchObject({ cwd: "/p", model: "a/b", thinking: "low", agentDir: "/pi" });
  expect(agent.tasks[0]?.check?.("passed")).toBeUndefined();
  expect(await grade("/p", found, "does a", RAN, { agent, model: "c/d", agentDir: undefined }, {})).toEqual({ passed: false, why: "it missed" });
  expect(agent.tasks[1]?.model).toBe("c/d");
  expect(agent.tasks[1]).not.toHaveProperty("thinking");
  const failing = fakeAgent(() => ({ failure: "no model" }));
  expect(await grade("/p", found, "does a", RAN, { agent: failing, model: undefined, agentDir: undefined }, {})).toEqual({ passed: false, why: "it could not be graded: no model" });
  const vague = fakeAgent(() => ({ output: "hmm" }));
  expect(await grade("/p", found, "does a", RAN, { agent: vague, model: undefined, agentDir: undefined }, {})).toEqual({ passed: false, why: "the grader gave no verdict" });
});

// spec: cli-test-test-1.9, cli-test-test-1.11, cli-test-test-1.17
test("runEval runs the prompt with the agent in the project, with GG_EVAL set, keeping every call, result and reply", async () => {
  const agent = fakeAgent(() => ({ failure: "it stopped", tokens: 7 }));
  const ran = await runEval("/p", "lint it", { TMPDIR: "/t" }, { agent, model: undefined, agentDir: "/pi" }, { model: "a/b" });
  expect(agent.tasks[0]).toMatchObject({ cwd: "/p", prompt: "lint it", model: "a/b", agentDir: "/pi", protects: ["specs"], env: { TMPDIR: "/t", GG_BIN: "", GG_EVAL: "1" } });
  expect(ran).toEqual({ transcript: ['call bash {"command":"ls"}', "result of bash: a.md", "reply: asked: lint it"], failure: "it stopped", tokens: 7 });
  expect((await runEval("/p", "x", {}, { agent: fakeAgent(() => ({})), model: undefined, agentDir: undefined }, {})).tokens).toBe(0);
});

/** A runner that keeps the progress it is told to show. */
function fakeRunner(parallel?: number): Runner & { said: string[] } {
  const said: string[] = [];
  return { say: (text) => said.push(text), detail: (lines) => said.push(`⎿ ${lines.join(" / ")}`), now: () => 0, since: () => "0.0s", env: { TMPDIR: "/t" }, parallel, said };
}

/** The prompts the eval agent was given: those of the tasks that are not grading. */
function evalPromptsOf(agent: { tasks: Task[] }): string[] {
  return agent.tasks.filter((task) => !task.prompt.startsWith("Grade")).map((task) => task.prompt);
}

// spec: cli-test-test-1.1, cli-test-test-1.4, cli-test-test-1.9, cli-test-test-1.10, cli-test-test-1.12, cli-test-test-1.13, cli-test-test-1.14, cli-test-test-1.16, cli-test-test-3.5
test("runGraded runs each eval as a prompt to the agent, in parallel, grades it, and lists each that failed by its id with why", async () => {
  const root = tempDir();
  files(root, { "specs/gg/lint.md": "# lint\n\n## 2. evals\n- 2.1 lints a spec with a typo\n- 2.2 lints a spec\n", "specs/gg/plan/plan.md": PLAN, "src/test/evals.ts": "" });
  const why: Record<string, string> = { "lints a spec with a typo": "failed: the reply misses the typo", "plans a spec with no issues": "failed: the reply plans nothing" };
  const agent = fakeAgent((task) => ({ output: Object.entries(why).find(([graded]) => task.prompt.includes(` ${graded}\n`))?.[1] ?? "passed" }));
  const grader: Grader = { agent, model: undefined, agentDir: undefined };
  const runner = fakeRunner();
  const result = await runGraded(root, {}, runner, grader);
  expect(evalPromptsOf(agent)).toEqual(["lints a spec with a typo", "lints a spec", "plans a spec with no issues"]);
  expect(agent.tasks[0]?.env).toEqual({ TMPDIR: "/t", GG_BIN: "", GG_EVAL: "1" });
  expect(runner.said).toEqual([
    "running 3 evals",
    "gg-lint-2.1 lints a spec with a typo failed (0.0s, 0 tokens)",
    "⎿ the reply misses the typo",
    "gg-lint-2.2 lints a spec passed (0.0s, 0 tokens)",
    "gg-plan-plan-2.1 plans a spec with no issues failed (0.0s, 0 tokens)",
    "⎿ the reply plans nothing",
  ]);
  expect(result).toEqual({
    suite: "evals",
    passed: 1,
    failed: 2,
    failures: ["gg-lint-2.1 lints a spec with a typo\n    why: the reply misses the typo", "gg-plan-plan-2.1 plans a spec with no issues\n    why: the reply plans nothing"],
    stubbed: [],
  });
  const failedRunner = fakeRunner(1);
  const failedAll = await runGraded(root, {}, failedRunner, { ...grader, agent: fakeAgent(() => ({ output: "failed" })) }, "gg-plan-plan-2.1");
  expect(failedAll.failures).toEqual(["gg-plan-plan-2.1 plans a spec with no issues"]);
  expect(failedRunner.said).toContain(`⎿ ${NO_REASON}`);
  const unrun = await runGraded(root, {}, fakeRunner(), undefined, "gg-plan-plan-2.1");
  expect(unrun.failures).toEqual(["gg-plan-plan-2.1 plans a spec with no issues\n    why: gg has no agent to run it with"]);
  expect(await runGraded(tempDir(), {}, fakeRunner(), grader)).toEqual({ suite: "evals", passed: 0, failed: 0, failures: [], stubbed: [] });
});

// spec: cli-test-test-1.14
test("runGraded runs as many evals at once as it may", async () => {
  const root = tempDir();
  files(root, { "specs/a.md": "## 2. evals\n- 2.1 a\n- 2.2 b\n- 2.3 c\n" });
  let running = 0;
  let most = 0;
  const agent: Agent = async (task) => {
    if (task.prompt.startsWith("Grade")) {
      return { failure: undefined, output: "passed" };
    }
    most = Math.max(most, ++running);
    await Bun.sleep(10);
    running--;
    return { failure: undefined, output: "" };
  };
  const grader: Grader = { agent, model: undefined, agentDir: undefined };
  expect((await runGraded(root, {}, fakeRunner(), grader)).passed).toBe(3);
  expect(most).toBe(3);
  most = 0;
  await runGraded(root, {}, fakeRunner(2), grader);
  expect(most).toBe(2);
});

// spec: cli-test-test-1.15, cli-test-test-1.18, cli-test-test-1.20, cli-test-test-1.22, config-config-3.4
test("runGraded fails what goes over the configured token limit, warns of marked items and runs the prompts the evals data gives", async () => {
  const root = tempDir();
  files(root, {
    "specs/gg/lint.md": "## 2. evals\n- 2.1 lints a spec # stubbed\n- 2.3 lints a long spec\n- 2.4 lints a short spec\n",
    "tests/evals/evals.json": JSON.stringify({ evals: [{ spec: "gg-lint-2.1", prompt: "lint specs/gg/lint.md" }] }),
  });
  const tokens: Record<string, number> = { "lints a long spec": DEFAULT_EVAL_TOKENS + 1, "lints a short spec": DEFAULT_EVAL_TOKENS };
  const agent = fakeAgent((task) => ({ output: "passed", tokens: tokens[task.prompt] ?? 0 }));
  const runner = fakeRunner();
  const result = await runGraded(root, {}, runner, { agent, model: undefined, agentDir: undefined });
  expect(evalPromptsOf(agent)).toEqual(["lint specs/gg/lint.md", "lints a long spec", "lints a short spec"]);
  expect(agent.tasks.filter((task) => task.prompt.startsWith("Grade")).map((task) => /^Eval: (\S+)/m.exec(task.prompt)?.[1])).toEqual(["gg-lint-2.4", "gg-lint-2.1"]);
  expect(agent.tasks.find((task) => task.prompt.includes("Eval: gg-lint-2.1"))?.prompt).toContain("Eval: gg-lint-2.1 lints a spec\n");
  expect(runner.said).toEqual(["running 3 evals", "gg-lint-2.1 lints a spec passed (0.0s, 0 tokens)", `gg-lint-2.3 lints a long spec failed (0.0s, ${DEFAULT_EVAL_TOKENS + 1} tokens)`, `⎿ it used ${DEFAULT_EVAL_TOKENS + 1} tokens, more than the limit of ${DEFAULT_EVAL_TOKENS} tokens`, `gg-lint-2.4 lints a short spec passed (0.0s, ${DEFAULT_EVAL_TOKENS} tokens)`]);
  expect(result).toEqual({
    suite: "evals",
    passed: 2,
    failed: 1,
    failures: [`gg-lint-2.3 lints a long spec\n    why: it used ${DEFAULT_EVAL_TOKENS + 1} tokens, more than the limit of ${DEFAULT_EVAL_TOKENS} tokens`],
    stubbed: ["gg-lint-2.1 lints a spec"],
  });
  const configured = await runGraded(root, { evalTokens: 10 }, fakeRunner(), { agent: fakeAgent(() => ({ output: "passed", tokens: 11 })), model: undefined, agentDir: undefined });
  expect(configured.failures[0]).toContain("it used 11 tokens, more than the limit of 10 tokens");
});
