import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Agent, Task } from "../agent/agent";
import { tempDir } from "../../tests/unit/helpers";
import { grade, gradePrompt, type Grader, type Runner, runGraded, specEvals, verdict, verdictRejects } from "./graded";
import type { Ran, Run } from "./run";

/** Writes `files` in the project `root`. */
function files(root: string, written: Record<string, string>): void {
  for (const [path, content] of Object.entries(written)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

const LINT = "# lint\n\n## 1. requirements\n- 1.1 lints a spec\n\n## 2. evals\n- 2.1 lints a spec with no issues\n- 2.2. lints a spec with a typo\n  - 2.2.1 says where\n\n## 3. options\n- 3.1 --fix fixes a spec\n";
const PLAN = "# plan\n\n## 1. requirements\n- 1.1 plans a spec\n\n## 2. evals\n- 2.1 plans a spec with no issues\n";

// spec: cli-test-test-1.9
test("specEvals finds each item of every spec file's evals section, and nothing outside it", () => {
  const root = tempDir();
  files(root, { "specs/gg/lint.md": LINT, "specs/gg/plan/plan.md": PLAN, "specs/specs.md": "# specs\n\n## 1. requirements\n- 1.1 written in typescript\n" });
  expect(specEvals(root)).toEqual([
    { file: "specs/gg/lint.md", number: "2.1", description: "lints a spec with no issues" },
    { file: "specs/gg/lint.md", number: "2.2", description: "lints a spec with a typo" },
    { file: "specs/gg/lint.md", number: "2.2.1", description: "says where" },
    { file: "specs/gg/plan/plan.md", number: "2.1", description: "plans a spec with no issues" },
  ]);
  expect(specEvals(root, "specs/gg/plan/plan.md")).toEqual([{ file: "specs/gg/plan/plan.md", number: "2.1", description: "plans a spec with no issues" }]);
  expect(specEvals(root, "specs/gone.md")).toEqual([]);
  expect(specEvals(tempDir())).toEqual([]);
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

// spec: cli-test-test-1.11
test("the grader sees the eval and everything its run wrote, in full", () => {
  const long = "call ".repeat(10_000);
  const prompt = gradePrompt({ file: "specs/a.md", number: "2.1", description: "does a" }, "make eval", { code: 0, stdout: `${long}reply`, stderr: "result" });
  expect(prompt).toContain("Eval: specs/a.md 2.1 does a");
  expect(prompt).toContain("`make eval`");
  expect(prompt).toContain("exited with 0");
  expect(prompt).toContain(`<stdout>\n${long}reply\n</stdout>`);
  expect(prompt).toContain("<stderr>\nresult\n</stderr>");
  expect(gradePrompt({ file: "a", number: "1", description: "b" }, "x", { code: null, stdout: "", stderr: "" })).toContain("could not be run");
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
  const found = { file: "specs/a.md", number: "2.1", description: "does a" };
  const ran: Ran = { code: 0, stdout: "out", stderr: "" };
  expect(await grade("/p", found, "make eval", ran, { agent, model: undefined, agentDir: "/pi" }, { model: "a/b", thinking: "low" })).toEqual({ passed: false, why: "it missed" });
  expect(agent.tasks[0]).toMatchObject({ cwd: "/p", model: "a/b", thinking: "low", agentDir: "/pi" });
  expect(agent.tasks[0]?.check?.("passed")).toBeUndefined();
  expect(await grade("/p", found, "make eval", ran, { agent, model: "c/d", agentDir: undefined }, {})).toEqual({ passed: false, why: "it missed" });
  expect(agent.tasks[1]?.model).toBe("c/d");
  expect(agent.tasks[1]).not.toHaveProperty("thinking");
  const failing = fakeAgent(() => ({ failure: "no model" }));
  expect(await grade("/p", found, "x", ran, { agent: failing, model: undefined, agentDir: undefined }, {})).toEqual({ passed: false, why: "it could not be graded: no model" });
  const vague = fakeAgent(() => ({ output: "hmm" }));
  expect(await grade("/p", found, "x", ran, { agent: vague, model: undefined, agentDir: undefined }, {})).toEqual({ passed: false, why: "the grader gave no verdict" });
});

/** A runner whose eval command replies to each prompt as `replies` says, keeping the prompts. */
function fakeRunner(replies: Record<string, string>): Runner & { said: string[]; prompts: string[]; calls: string[] } {
  const said: string[] = [];
  const prompts: string[] = [];
  const calls: string[] = [];
  const run: Run = async (command, args, _cwd, _onStdout, env, input) => {
    calls.push(`${command} ${args.join(" ")} ${env?.TMPDIR}`);
    prompts.push(input ?? "");
    return { code: 0, stdout: replies[input ?? ""] ?? "", stderr: "" };
  };
  return { run, say: (text) => said.push(text), now: () => 0, since: () => "0.0s", env: { TMPDIR: "/t" }, said, prompts, calls };
}

// spec: cli-test-test-1.9, cli-test-test-1.10, cli-test-test-1.12
test("runGraded runs each eval with the eval command, grades it, and lists each that failed with why", async () => {
  const root = tempDir();
  files(root, { "specs/gg/lint.md": "# lint\n\n## 2. evals\n- 2.1 lints a spec with a typo\n- 2.2 lints a spec\n", "specs/gg/plan/plan.md": PLAN });
  const runner = fakeRunner({ "lints a spec with a typo": "no issues", "plans a spec with no issues": "nothing planned" });
  const why: Record<string, string> = { "lints a spec with a typo": "failed: the reply misses the typo", "plans a spec with no issues": "failed: the reply plans nothing" };
  const agent = fakeAgent((task) => ({ output: Object.entries(why).find(([graded]) => task.prompt.includes(` ${graded}\n`))?.[1] ?? "passed" }));
  const grader: Grader = { agent, model: undefined, agentDir: undefined };
  const result = await runGraded(root, "make eval", {}, runner, grader);
  expect(runner.prompts).toEqual(["lints a spec with a typo", "lints a spec", "plans a spec with no issues"]);
  expect(runner.calls[0]).toBe("sh -c make eval /t");
  expect(runner.said).toEqual([
    "running 3 evals",
    "2.1 lints a spec with a typo failed (0.0s)",
    "2.2 lints a spec passed (0.0s)",
    "2.1 plans a spec with no issues failed (0.0s)",
  ]);
  expect(result).toEqual({
    suite: "evals",
    passed: 1,
    failed: 2,
    failures: ["2.1 lints a spec with a typo\n    why: the reply misses the typo", "2.1 plans a spec with no issues\n    why: the reply plans nothing"],
    stubbed: [],
  });
  const only = fakeRunner({});
  const failedAll = await runGraded(root, "make eval", {}, only, { ...grader, agent: fakeAgent(() => ({ output: "failed" })) }, "specs/gg/plan/plan.md");
  expect(failedAll.failures).toEqual(["2.1 plans a spec with no issues"]);
  const ungraded = await runGraded(root, "make eval", {}, fakeRunner({}), undefined, "specs/gg/plan/plan.md");
  expect(ungraded.failures).toEqual(["2.1 plans a spec with no issues\n    why: gg has no agent to grade it with"]);
});
