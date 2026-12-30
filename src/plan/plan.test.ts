import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { pressed, sink, tempDir } from "../../tests/unit/helpers";
import type { Agent, Done, Task } from "../agent/agent";
import { instructions } from "../agent/agent";
import { BDD_PROTECTS, PLAN_PROTECTS } from "../hook/hook";
import { bddPrompt } from "../bdd/bdd";
import * as lock from "../state/lock";
import * as plan from "./fixes";
import { FEATURE_TEMPLATE } from "../scaffold/scaffold";
import { GENERATE_SKILL } from "../generate/generate";
import { confirm, GG_BIN_ENV, Keys, PLAN_FEATURE_TEMPLATE, PLAN_INBUILT_SPECS, PLAN_RUNS, PLAN_SCHEMA, PLAN_SKILL, planPrompt, planSpecs } from "./plan";

/** An agent whose runs end, in turn, as `runs` says, each after reading a file and saying its output. */
function agentEnding(...runs: Partial<Done>[]): Agent & { tasks: Task[] } {
  const tasks: Task[] = [];
  const agent: Agent = async (task, watcher) => {
    const done = { failure: undefined, output: "", ...runs[tasks.length] };
    tasks.push(task);
    watcher.thinking();
    watcher.tool("read", { path: "specs/a.md" });
    watcher.says(done.output);
    return done;
  };
  return Object.assign(agent, { tasks });
}

/** An agent whose plan output is `output`. */
function planningAgent(output: string): Agent & { tasks: Task[] } {
  return agentEnding({ output });
}

test("confirm reads a y, n or a keypress, one answer at a time", async () => {
  const answer = (keys: string) => confirm(new Keys(pressed(keys)));
  expect([await answer("y"), await answer("Y"), await answer("x\n y")]).toEqual(["y", "y", "y"]);
  expect([await answer("n"), await answer("N"), await answer("")]).toEqual(["n", "n", "n"]);
  expect([await answer("a"), await answer("A"), await answer("x a")]).toEqual(["a", "a", "a"]);
  const keys = new Keys(pressed("y\nn\na"));
  expect([await confirm(keys), await confirm(keys), await confirm(keys)]).toEqual(["y", "n", "a"]);
  await keys.close();
  await new Keys({ [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) }) }).close();
});

/** Plan output suggesting two fixes to a.md, and a project directory holding it. */
const SUGGESTED = JSON.stringify([
  { specFile: "a.md", specNumber: "1", suggestedFix: "- 1 ONE" },
  { specFile: "a.md", specNumber: "3", suggestedFix: "" },
]);
const SHOWN_ONE = "\n  # a.md 1 will be replaced\n  ~ - 1 one\n    -> - 1 ONE\n\nAccept? (y/n/a) ";
const SHOWN_THREE = "\n  # a.md 3 will be deleted\n\nAccept? (y/n/a) ";

/** What plan shows of the two fixes in `SUGGESTED`, ending with its summary. */
function shown(changed: number, rejected: number, ignored: number): string {
  return `\n${plan.INTRO}${SHOWN_ONE}${SHOWN_THREE}\n${plan.summary(changed, rejected, ignored)}`;
}

/** What plan shows when no fix is suggested. */
function passed(ignored: number): string {
  return `\n${plan.PASS}\n${plan.summary(0, 0, ignored)}`;
}

/** What plan ends with: the output of `gg state ls`, listing `rows` then its summary. */
function listing(summary: string, rows = ""): string {
  return `\n$ gg state ls\n\n${rows === "" ? "" : `${rows}\n`}${summary}\n`;
}
/** The listing of a project with no specs. */
const NONE = listing("0 modified, 0 added, 0 planned, 0 removed, 0 applied");

function project(): string {
  const root = tempDir();
  writeFileSync(join(root, "a.md"), "- 1 one\n- 2 two\n- 3 three\n");
  return root;
}

function spec(root: string, file = "a.md"): string {
  return readFileSync(join(root, file), "utf8");
}

async function planWithAgent(agent: Agent, root: string, keys: string, flags: { fix?: boolean; verbose?: boolean } = {}) {
  const [out, err] = [sink(), sink()];
  const options = { fix: flags.fix ?? true, verbose: flags.verbose ?? false, model: "fake/fake", agentDir: "/pi" };
  const code = await planSpecs(agent, root, options, new Keys(pressed(keys)), out.write, err.write);
  return { code, out: out.text(), err: err.text() };
}

function planWith(output: string, root: string, keys: string) {
  return planWithAgent(planningAgent(output), root, keys);
}

test("the agent is asked to run the plan skill, with its schema, under the plan skill's hooks", async () => {
  const [agent, root] = [planningAgent("[]"), project()];
  await planWithAgent(agent, root, "");
  expect(agent.tasks).toMatchObject([{ cwd: root, prompt: planPrompt(), model: "fake/fake", agentDir: "/pi", protects: PLAN_PROTECTS }]);
  expect(planPrompt()).toStartWith(`${instructions(PLAN_SKILL)}\n\n[schema.json](schema.json):\n\n\`\`\`json\n{`);
  expect(planPrompt()).toContain(`${PLAN_SCHEMA.trim()}\n\`\`\`\n\n[feature.tpl](feature.tpl):\n\n\`\`\`\n# <arg>\n`);
  expect(planPrompt()).toContain(`${PLAN_FEATURE_TEMPLATE.trim()}\n\`\`\`\n\n[inbuilt.md](inbuilt.md):\n\n\`\`\`markdown\n# gg's inbuilt specs\n`);
  expect(planPrompt()).toEndWith(`${PLAN_INBUILT_SPECS.trim()}\n\`\`\``);
  const check = agent.tasks[0]?.check;
  expect(check?.("[]")).toBeUndefined();
  expect(check?.("PASS")).toStartWith("plan output must be only a JSON array");
});

test("the skills gg carries are the project's, as they are", () => {
  const skill = (file: string) => readFileSync(join(import.meta.dir, "skill", file), "utf8");
  expect(PLAN_SKILL).toBe(skill("SKILL.md"));
  expect(PLAN_SCHEMA).toBe(skill("schema.json"));
  expect(PLAN_FEATURE_TEMPLATE).toBe(skill("feature.tpl"));
  expect(PLAN_INBUILT_SPECS).toBe(skill("inbuilt.md"));
});

test("gg's inbuilt specs, which the plan skill checks the specs against, are the generate skill's conventions, as they are", () => {
  // spec: cli-plan-plan-1.9.11
  const [, conventions = ""] = /## Conventions\n\n[^\n]*\n\n([\s\S]*?)\n\n## /.exec(GENERATE_SKILL) ?? [];
  expect(conventions).toStartWith("- bdds:");
  expect(PLAN_INBUILT_SPECS).toEndWith(`\n\n${conventions}\n`);
  expect(PLAN_SKILL).toContain("[inbuilt.md](inbuilt.md)");
});

test("the feature template plan checks feature specs against is the one gg scaffold feature uses", () => {
  expect(PLAN_FEATURE_TEMPLATE).toBe(FEATURE_TEMPLATE);
});

test("plan shows each fix and applies the accepted ones, without the agent", async () => {
  const [agent, root] = [planningAgent(SUGGESTED), project()];
  expect(await planWithAgent(agent, root, "yn")).toEqual({ code: 0, out: `${shown(1, 1, 0)}${NONE}`, err: "" });
  expect(spec(root)).toBe("- 1 ONE\n- 2 two\n- 3 three\n");
  expect(agent.tasks).toHaveLength(1);
  expect(await planWith(SUGGESTED, root, "ny")).toMatchObject({ code: 0 });
  expect(spec(root)).toBe("- 1 ONE\n- 2 two\n");
});

test("plan accepts every fix left, without asking again, once the user accepts all", async () => {
  const root = project();
  const shownAll = `\n${plan.INTRO}${SHOWN_ONE}\n  # a.md 3 will be deleted\n\n${plan.summary(2, 0, 0)}`;
  expect(await planWith(SUGGESTED, root, "a")).toEqual({ code: 0, out: `${shownAll}${NONE}`, err: "" });
  expect(spec(root)).toBe("- 1 ONE\n- 2 two\n");
});

test("plan tells herdr gg needs input while it waits for each answer, and is working again once answered", async () => {
  // spec: cli-plan-plan-2.14, herdr-integration-herdr-integration-1.6
  const told: string[] = [];
  const [out, err] = [sink(), sink()];
  const options = { fix: true, verbose: false, model: "fake/fake", agentDir: "/pi", notify: (status: string) => void told.push(status) };
  expect(await planSpecs(planningAgent(SUGGESTED), project(), options, new Keys(pressed("yn")), out.write, err.write)).toBe(0);
  expect(told).toEqual(["needs input", "working", "needs input", "working"]);
  told.length = 0;
  await planSpecs(planningAgent(SUGGESTED), project(), options, new Keys(pressed("a")), out.write, err.write);
  expect(told).toEqual(["needs input", "working"]);
});

test("plan rejects fixes left when input ends", async () => {
  const root = project();
  expect(await planWith(SUGGESTED, root, "y")).toMatchObject({ code: 0, out: `${shown(1, 1, 0)}${NONE}` });
  expect(spec(root)).toBe("- 1 ONE\n- 2 two\n- 3 three\n");
});

test("plan without fixes says the specs pass", async () => {
  expect(await planWith("[]", project(), "")).toEqual({ code: 0, out: `${passed(0)}${NONE}`, err: "" });
});

test("plan reads the agent's final message only, and shows no progress", async () => {
  expect(await planWithAgent(planningAgent("[]"), project(), "")).toEqual({ code: 0, out: `${passed(0)}${NONE}`, err: "" });
});

test("plan with verbose logs all output", async () => {
  const ran = await planWithAgent(planningAgent(" []\n"), project(), "", { verbose: true });
  expect(ran).toEqual({ code: 0, out: `[]\n${passed(0)}${NONE}`, err: "thinking ...\nreading 1 file ...\n" });
});

test("plan without --fix lists the items it flags, without their fixes, and fails", async () => {
  const root = specsProject();
  lock.add(root, "specs/a.md", "1");
  const ran = await planWithAgent(planningAgent(SPECS_SUGGESTED), root, "yy", { fix: false });
  const listed = "\n  # specs/a.md 1 fails plan\n  - 1 one\n\n  # specs/a.md 3 fails plan\n  - 3 three\n";
  expect(ran).toEqual({
    code: 1,
    out: `\n${plan.FOUND}${listed}\n${plan.summary(0, 0, 1)}${listing("0 modified, 2 added, 1 planned, 0 removed, 0 applied", "specs/a.md:1  added\nspecs/a.md:2  planned\nspecs/a.md:3  added\n")}`,
    err: "gg: 2 specs fail plan: run `gg plan --fix` to fix them\n",
  });
  expect(spec(root, "specs/a.md")).toBe("- 1 one\n- 2 two\n- 3 three\n");
  expect(locked(root)).toEqual(["2"]);
});

test("plan without --fix passes when it flags nothing, and shows an item that is not there as not found", async () => {
  const root = specsProject();
  expect(await planWithAgent(planningAgent("[]"), root, "", { fix: false })).toEqual({ code: 0, out: `${passed(0)}${listing("0 modified, 0 added, 3 planned, 0 removed, 0 applied", "specs/a.md:1  planned\nspecs/a.md:2  planned\nspecs/a.md:3  planned\n")}`, err: "" });
  expect(locked(root)).toEqual(["1", "2", "3"]);
  const missing = JSON.stringify([{ specFile: "../b.md", specNumber: "1", suggestedFix: "" }]);
  const ran = await planWithAgent(planningAgent(missing), root, "", { fix: false });
  expect(ran.code).toBe(1);
  expect(ran.out).toContain("  # ../b.md 1 fails plan\n  (not found)\n");
});

test("plan without --fix fails when the lockfile cannot be written", async () => {
  const root = specsProject();
  mkdirSync(join(root, lock.FILE));
  const ran = await planWithAgent(planningAgent("[]"), root, "", { fix: false });
  expect(ran.code).toBe(1);
  expect(ran.err).toStartWith("gg: failed to write specs.lock: ");
});

/** A project directory whose specs hold three items, in a spec a bdd covers. */
/** The bdd of specs/a.md, with a scenario for each of its items. */
const TAGGED = "Feature: a\n\n  @a-1\n  Scenario: one\n\n  @a-2\n  Scenario: two\n\n  @a-3\n  Scenario: three\n";

function specsProject(): string {
  const root = tempDir();
  mkdirSync(join(root, "specs"));
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n- 2 two\n- 3 three\n");
  mkdirSync(join(root, "tests/bdd/features"), { recursive: true });
  writeFileSync(join(root, "tests/bdd/features/a.feature"), TAGGED);
  return root;
}

/** The numbers of the items in the lockfile under `root`. */
function locked(root: string): string[] {
  return lock.entries(root).map((item) => item.number);
}

/** A project directory whose specs hold three items, all in the lockfile. */
function lockedProject(): string {
  const root = specsProject();
  ["1", "2", "3"].forEach((number) => lock.add(root, "specs/a.md", number));
  return root;
}

/** Plan output suggesting `suggested` for item 1 of specs/a.md. */
function suggesting(suggested: string): string {
  return JSON.stringify([{ specFile: "specs/a.md", specNumber: "1", suggestedFix: suggested }]);
}

const SPECS_SUGGESTED = SUGGESTED.replaceAll('"a.md"', '"specs/a.md"');

test("plan adds every drifted item when it suggests no fix", async () => {
  const root = specsProject();
  lock.add(root, "specs/a.md", "2");
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n- 2 TWO\n- 3 three\n");
  expect(await planWith("[]", root, "")).toMatchObject({ code: 0, err: "" });
  expect(locked(root)).toEqual(["1", "2", "3"]);
  expect(lock.drift(root)).toEqual([]);
});

test("plan adds an accepted item and removes a rejected one", async () => {
  const root = lockedProject();
  const before = lock.entries(root);
  const ran = await planWith(SPECS_SUGGESTED, root, "yn");
  const failed = `\n${plan.failed([{ file: "specs/a.md", number: "3" }])}`;
  expect(ran).toEqual({ code: 1, out: `${shown(1, 1, 3).replaceAll("a.md", "specs/a.md")}${failed}${listing("0 modified, 1 added, 2 planned, 0 removed, 0 applied", "specs/a.md:1  planned\nspecs/a.md:2  planned\nspecs/a.md:3  added\n")}`, err: "" });
  expect(locked(root)).toEqual(["1", "2"]);
  const after = lock.entries(root);
  expect(after[0]).not.toEqual(before[0]);
  expect(after[1]).toEqual(before[1]);
  expect(lock.locked(root)).toBe(2);
});

test("plan leaves a deleted item in the lockfile, as removed", async () => {
  const root = lockedProject();
  expect(await planWith(SPECS_SUGGESTED, root, "ny")).toMatchObject({ code: 1, err: "" });
  expect(locked(root)).toEqual(["2", "3"]);
  expect(lock.removed(root).map((item) => item.number)).toEqual(["3"]);
  expect(lock.drift(root).map((item) => item.number)).toEqual(["1"]);
});

test("plan leaves an item the lockfile does not hold out of it when rejected", async () => {
  const root = specsProject();
  expect(await planWith(suggesting("- 1 ONE"), root, "n")).toMatchObject({ code: 1, err: "" });
  expect(locked(root)).toEqual(["2", "3"]);
  expect(await planWith(suggesting("- 1 ONE"), root, "y")).toMatchObject({ code: 0, err: "" });
  expect(locked(root)).toEqual(["1", "2", "3"]);
});

test("plan locks a renumbered item under its new number", async () => {
  const root = lockedProject();
  expect(await planWith(suggesting("- 4 one"), root, "y")).toMatchObject({ code: 0, err: "" });
  expect(locked(root)).toEqual(["1", "2", "3", "4"]);
  expect(lock.removed(root).map((item) => item.number)).toEqual(["1"]);
  expect(await planWith(suggesting("- 4 one"), root, "y")).toMatchObject({ code: 1, err: "gg: fix does not apply to specs/a.md 1\n" });
  expect(locked(root)).toEqual(["1", "2", "3", "4"]);
});

test("plan plans again the items an accepted fix made drift, until none but the rejected ones drift", async () => {
  const root = specsProject();
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n- 2 two\n  of two\n- 3 three\n");
  lock.add(root, "specs/a.md", "1");
  // The second round suggests a fix for item 3 again, which is not shown, and for item 4, the item the fix of 3 added.
  const second = JSON.stringify([
    { specFile: "specs/a.md", specNumber: "3", suggestedFix: "- 3 THREE" },
    { specFile: "specs/a.md", specNumber: "4", suggestedFix: "- 4 FOUR" },
  ]);
  const agent = agentEnding(
    { output: JSON.stringify([{ specFile: "specs/a.md", specNumber: "2", suggestedFix: "" }, { specFile: "specs/a.md", specNumber: "3", suggestedFix: "- 3 three\n- 4 four" }]) },
    { output: second },
    { output: "[]" },
  );
  const ran = await planWithAgent(agent, root, "nyy");
  expect(ran).toMatchObject({ code: 1, err: "" });
  // Item 4, added and passing plan, has no scenario yet: the bdd skill adds them. spec: cli-plan-plan-1.22
  expect(agent.tasks).toHaveLength(3);
  expect(agent.tasks[2]?.prompt).toBe(bddPrompt([], [{ file: "specs/a.md", path: "", number: "4", state: "added" }]));
  expect(ran.out).toEndWith(`${plan.summary(2, 1, 1)}\n${plan.failed([{ file: "specs/a.md", number: "2" }])}${listing("0 modified, 1 added, 3 planned, 0 removed, 0 applied", "specs/a.md:1  planned\nspecs/a.md:2  added\nspecs/a.md:3  planned\nspecs/a.md:4  planned\n")}`);
  expect(ran.out).not.toContain("- 3 THREE");
  expect(spec(root, "specs/a.md")).toBe("- 1 one\n- 2 two\n  of two\n- 3 three\n- 4 FOUR\n");
  expect(lock.drift(root).map((item) => item.number)).toEqual(["2"]);
});

test("plan stops planning again at the first round the specs fail", async () => {
  const root = specsProject();
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n- 2 two\n  of two\n- 3 three\n");
  lock.add(root, "specs/a.md", "1");
  const agent = agentEnding(
    { output: JSON.stringify([{ specFile: "specs/a.md", specNumber: "2", suggestedFix: "" }]) },
    { output: suggesting("- 1 ONE") },
    { output: "[]" },
  );
  expect(await planWithAgent(agent, root, "y", { fix: false })).toMatchObject({ code: 1 });
  expect(agent.tasks).toHaveLength(1);
  const fixing = agentEnding({ output: JSON.stringify([{ specFile: "specs/a.md", specNumber: "2", suggestedFix: "" }]) }, { output: "nope" });
  expect(await planWithAgent(fixing, root, "y")).toMatchObject({ code: 1, err: "gg: invalid plan output: JSON Parse error: Unexpected identifier \"nope\"\n" });
  expect(fixing.tasks).toHaveLength(2);
});

test("plan leaves an item whose accepted fix is not an item in the lockfile, as removed", async () => {
  const root = lockedProject();
  expect(await planWith(suggesting("one"), root, "y")).toMatchObject({ code: 0, err: "" });
  expect(locked(root)).toEqual(["1", "2", "3"]);
  expect(lock.removed(root).map((item) => item.number)).toEqual(["1"]);
});

test("plan does not touch the lockfile when its output is not an array of fixes", async () => {
  const root = specsProject();
  const ran = await planWith("FAIL\n", root, "yy");
  expect(ran).toMatchObject({ code: 1, out: "" });
  expect(ran.err).toStartWith("gg: invalid plan output: ");
  expect(existsSync(join(root, lock.FILE))).toBe(false);
});

test("plan fails when the lockfile cannot be written", async () => {
  const root = specsProject();
  mkdirSync(join(root, lock.FILE));
  const ran = await planWith(suggesting("- 1 ONE"), root, "y");
  expect(ran.code).toBe(1);
  expect(ran.err).toStartWith("gg: failed to write specs.lock: ");
});

test("plan fails when an accepted fix does not apply", async () => {
  const root = project();
  writeFileSync(join(root, "a.md"), "changed\n");
  expect(await planWith(SUGGESTED, root, "nn")).toMatchObject({ code: 0, err: "" });
  expect(await planWith(SUGGESTED, root, "yn")).toMatchObject({ code: 1, err: "gg: fix does not apply to a.md 1\n" });
  expect(spec(root)).toBe("changed\n");
});

test("plan fails when the file is missing, cannot be written or is outside the project", async () => {
  const missing = await planWith(SUGGESTED, tempDir(), "yy");
  expect(missing).toMatchObject({ code: 1, err: "gg: fix does not apply to a.md 1\ngg: fix does not apply to a.md 3\n" });

  const root = project();
  chmodSync(join(root, "a.md"), 0o444);
  expect(await planWith(SUGGESTED, root, "yn")).toMatchObject({ code: 1, err: "gg: fix does not apply to a.md 1\n" });
  chmodSync(join(root, "a.md"), 0o644);

  mkdirSync(join(root, "sub"));
  const outside = await planWith(SUGGESTED.replaceAll('"a.md"', '"../a.md"'), join(root, "sub"), "yy");
  expect(outside.code).toBe(1);
  expect(outside.err).toContain("gg: fix does not apply to ../a.md 1\n");
  expect(spec(root)).toBe("- 1 one\n- 2 two\n- 3 three\n");
});

test("plan runs the skill again when a run fails", async () => {
  const [agent, root] = [agentEnding({ failure: "boom" }, { output: "[]" }), project()];
  expect(await planWithAgent(agent, root, "")).toEqual({ code: 0, out: `${passed(0)}${NONE}`, err: "" });
  expect(agent.tasks).toHaveLength(2);
});

test("plan fails, without reviewing, when every run fails", async () => {
  const root = project();
  const agent = agentEnding(...Array.from({ length: PLAN_RUNS + 1 }, () => ({ failure: "boom", output: SUGGESTED })));
  expect(await planWithAgent(agent, root, "yy")).toEqual({ code: 1, out: "", err: "gg: failed to plan: boom\n" });
  expect(agent.tasks).toHaveLength(PLAN_RUNS);
  expect(spec(root)).toBe("- 1 one\n- 2 two\n- 3 three\n");
});

/** An agent that plans with `output`, then, asked to generate bdds, writes the bdd of each spec in `writes`. */
function bddWritingAgent(output: string, writes: string[], failure?: string): Agent & { tasks: Task[] } {
  const tasks: Task[] = [];
  const agent: Agent = async (task, watcher) => {
    tasks.push(task);
    if (tasks.length === 1) {
      watcher.says(output);
      return { failure: undefined, output };
    }
    for (const file of writes) {
      mkdirSync(dirname(join(task.cwd, file)), { recursive: true });
      writeFileSync(join(task.cwd, file), "Feature: b\n");
    }
    watcher.thinking();
    watcher.tool("write", { path: writes[0] });
    watcher.says("wrote the bdds");
    return { failure, output: "wrote the bdds" };
  };
  return Object.assign(agent, { tasks });
}

/** The listing of uncoveredProject once its four items pass plan. */
const FOUR = listing(
  "0 modified, 0 added, 4 planned, 0 removed, 0 applied",
  "specs/a.md:1    planned\nspecs/a.md:2    planned\nspecs/a.md:3    planned\nspecs/b/b.md:1  planned\n",
);

/** A project of specsProject with a spec no bdd covers. */
function uncoveredProject(): string {
  const root = specsProject();
  mkdirSync(join(root, "specs/b"));
  writeFileSync(join(root, "specs/b/b.md"), "- 1 b\n");
  return root;
}

test("plan generates a bdd with the bdd skill for each spec no bdd covers, once the specs pass", async () => {
  const root = uncoveredProject();
  const agent = bddWritingAgent("[]", ["tests/bdd/features/b/b.feature"]);
  expect(await planWithAgent(agent, root, "", { fix: false })).toEqual({ code: 0, out: `${passed(0)}${FOUR}`, err: "" });
  expect(agent.tasks).toHaveLength(2);
  expect(agent.tasks[1]).toMatchObject({ cwd: root, prompt: bddPrompt(["specs/b/b.md"]), model: "fake/fake", agentDir: "/pi", protects: BDD_PROTECTS });
  expect(existsSync(join(root, "tests/bdd/features/b/b.feature"))).toBe(true);
  const again = bddWritingAgent("[]", []);
  expect(await planWithAgent(again, root, "")).toEqual({ code: 0, out: `${passed(4)}${FOUR}`, err: "" });
  expect(again.tasks).toHaveLength(1);
});

test("plan generates no bdd while the specs fail it", async () => {
  const root = uncoveredProject();
  const agent = bddWritingAgent(SPECS_SUGGESTED, ["tests/bdd/features/b/b.feature"]);
  expect(await planWithAgent(agent, root, "", { fix: false })).toMatchObject({ code: 1 });
  expect(agent.tasks).toHaveLength(1);
});

test("plan with verbose shows what the bdd skill says and does", async () => {
  const root = uncoveredProject();
  const agent = bddWritingAgent("[]", ["tests/bdd/features/b/b.feature"]);
  const ran = await planWithAgent(agent, root, "", { verbose: true });
  const out = `[]\n\n${plan.PASS}wrote the bdds\n\n${plan.summary(0, 0, 0)}${FOUR}`;
  expect(ran).toEqual({ code: 0, out, err: "thinking ...\nwriting 1 file ...\n" });
});

test("plan fails when a spec is left that no bdd covers, or the bdd skill fails", async () => {
  const left = await planWithAgent(bddWritingAgent("[]", []), uncoveredProject(), "");
  expect(left).toEqual({ code: 1, out: `${passed(0)}${FOUR}`, err: "gg: no bdd was generated for specs/b/b.md\n" });
  const failed = await planWithAgent(bddWritingAgent("[]", [], "boom"), uncoveredProject(), "");
  expect(failed).toEqual({ code: 1, out: `${passed(0)}${FOUR}`, err: "gg: failed to generate bdds: boom\n" });
});

test("the plan skill lists the drifted specs with the running gg, which plan names in GG_BIN", async () => {
  delete process.env[GG_BIN_ENV];
  await planWithAgent(planningAgent("[]"), project(), "");
  expect(process.env[GG_BIN_ENV]).toBe(process.execPath);
  expect(PLAN_SKILL).toContain('"${GG_BIN:-result/bin/gg}" state ls');
});

test("plan applies a fix only to the item the skill identified, and locks the other items of its number", async () => {
  const root = specsProject();
  const content = "# tech stack\n- 1.1 typescript\n- 1.2 one thing\n\n# coding\n- 1.1 tests\n- 1.2 one thing\n";
  writeFileSync(join(root, "specs/a.md"), content);
  const output = JSON.stringify([{ specFile: "specs/a.md", specNumber: "1.2", specPath: "coding", suggestedFix: "" }]);
  expect(await planWith(output, root, "y")).toMatchObject({ code: 0, err: "" });
  expect(spec(root, "specs/a.md")).toBe(content.replace("- 1.1 tests\n- 1.2 one thing\n", "- 1.1 tests\n"));
  expect(lock.drift(root)).toEqual([]);
  expect(lock.entries(root).map((item) => `${item.path} ${item.number}`)).toEqual(["tech stack 1.1", "coding 1.1", "tech stack 1.2"]);
});

test("plan does not apply a fix that does not say which of the items of its number it is for", async () => {
  const root = specsProject();
  const content = "# tech stack\n- 1.1 typescript\n# coding\n- 1.1 tests\n";
  writeFileSync(join(root, "specs/a.md"), content);
  const ran = await planWith(JSON.stringify([{ specFile: "specs/a.md", specNumber: "1.1", suggestedFix: "" }]), root, "y");
  expect(ran).toMatchObject({ code: 1, err: "gg: fix does not apply to specs/a.md 1.1\n" });
  expect(spec(root, "specs/a.md")).toBe(content);
  const rejected = await planWith(JSON.stringify([{ specFile: "specs/a.md", specNumber: "1.1", suggestedFix: "" }]), root, "n");
  expect(rejected).toMatchObject({ code: 1, err: "" });
  expect(rejected.out).toContain(plan.failed([{ file: "specs/a.md", number: "1.1" }, { file: "specs/a.md", number: "1.1" }]));
});

test("plan leaves in the lockfile, as removed, each item whose spec no longer exists", async () => {
  const root = lockedProject();
  mkdirSync(join(root, "specs/b"));
  writeFileSync(join(root, "specs/b/b.md"), "- 1 b\n");
  lock.add(root, "specs/b/b.md", "1");
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n- 2 two\n");
  rmSync(join(root, "specs/b"), { recursive: true });
  const ran = await planWith("[]", root, "");
  const rows = "specs/a.md:1    planned\nspecs/a.md:2    planned\nspecs/a.md:3    removed\nspecs/b/b.md:1  removed\n";
  expect(ran).toEqual({ code: 0, out: `${passed(2)}${listing("0 modified, 0 added, 2 planned, 2 removed, 0 applied", rows)}`, err: "" });
  expect(lock.entries(root).map((item) => `${item.file} ${item.number}`)).toEqual(["specs/a.md 1", "specs/a.md 2", "specs/a.md 3", "specs/b/b.md 1"]);
});
