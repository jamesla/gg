import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { pressed, sink, tempDir } from "../../tests/unit/helpers";
import type { Agent, Done, Task } from "../agent/agent";
import { instructions } from "../generate/generate";
import { LINT_PROTECTS } from "../hook/hook";
import * as lock from "../state/lock";
import * as lint from "./fixes";
import { FEATURE_TEMPLATE } from "../scaffold/scaffold";
import { confirm, Keys, LINT_FEATURE_TEMPLATE, LINT_RUNS, LINT_SCHEMA, LINT_SKILL, lintPrompt, lintSpecs } from "./lint";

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

/** An agent whose lint output is `output`. */
function lintingAgent(output: string): Agent & { tasks: Task[] } {
  return agentEnding({ output });
}

test("confirm reads a y or n keypress, one answer at a time", async () => {
  const answer = (keys: string) => confirm(new Keys(pressed(keys)));
  expect([await answer("y"), await answer("Y"), await answer("x\n y")]).toEqual([true, true, true]);
  expect([await answer("n"), await answer("N"), await answer("")]).toEqual([false, false, false]);
  const keys = new Keys(pressed("y\nn\n"));
  expect([await confirm(keys), await confirm(keys)]).toEqual([true, false]);
  await keys.close();
  await new Keys({ [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) }) }).close();
});

/** Lint output suggesting two fixes to a.md, and a project directory holding it. */
const SUGGESTED = JSON.stringify([
  { specFile: "a.md", specNumber: "1", suggestedFix: "- 1 ONE" },
  { specFile: "a.md", specNumber: "3", suggestedFix: "" },
]);
const SHOWN_ONE = "\n  # a.md 1 will be replaced\n  ~ - 1 one\n    -> - 1 ONE\n\nAccept? (y/n) ";
const SHOWN_THREE = "\n  # a.md 3 will be deleted\n\nAccept? (y/n) ";

/** What lint shows of the two fixes in `SUGGESTED`, ending with its summary. */
function shown(changed: number, rejected: number, ignored: number): string {
  return `\n${lint.INTRO}${SHOWN_ONE}${SHOWN_THREE}\n${lint.summary(changed, rejected, ignored)}`;
}

/** What lint shows when no fix is suggested. */
function passed(ignored: number): string {
  return `\n${lint.PASS}\n${lint.summary(0, 0, ignored)}`;
}

function project(): string {
  const root = tempDir();
  writeFileSync(join(root, "a.md"), "- 1 one\n- 2 two\n- 3 three\n");
  return root;
}

function spec(root: string, file = "a.md"): string {
  return readFileSync(join(root, file), "utf8");
}

async function lintWithAgent(agent: Agent, root: string, keys: string, flags: { fix?: boolean; verbose?: boolean } = {}) {
  const [out, err] = [sink(), sink()];
  const options = { fix: flags.fix ?? true, verbose: flags.verbose ?? false, model: "fake/fake", agentDir: "/pi" };
  const code = await lintSpecs(agent, root, options, new Keys(pressed(keys)), out.write, err.write);
  return { code, out: out.text(), err: err.text() };
}

function lintWith(output: string, root: string, keys: string) {
  return lintWithAgent(lintingAgent(output), root, keys);
}

test("the agent is asked to run the lint skill, with its schema, under the lint skill's hooks", async () => {
  const [agent, root] = [lintingAgent("[]"), project()];
  await lintWithAgent(agent, root, "");
  expect(agent.tasks).toMatchObject([{ cwd: root, prompt: lintPrompt(), model: "fake/fake", agentDir: "/pi", protects: LINT_PROTECTS }]);
  expect(lintPrompt()).toStartWith(`${instructions(LINT_SKILL)}\n\n[schema.json](schema.json):\n\n\`\`\`json\n{`);
  expect(lintPrompt()).toContain(`${LINT_SCHEMA.trim()}\n\`\`\`\n\n[feature.tpl](feature.tpl):\n\n\`\`\`\n# <arg>\n`);
  expect(lintPrompt()).toEndWith(`${LINT_FEATURE_TEMPLATE.trim()}\n\`\`\``);
  const check = agent.tasks[0]?.check;
  expect(check?.("[]")).toBeUndefined();
  expect(check?.("PASS")).toStartWith("lint output must be only a JSON array");
});

test("the skills gg carries are the project's, as they are", () => {
  const skill = (file: string) => readFileSync(join(import.meta.dir, "skill", file), "utf8");
  expect(LINT_SKILL).toBe(skill("SKILL.md"));
  expect(LINT_SCHEMA).toBe(skill("schema.json"));
  expect(LINT_FEATURE_TEMPLATE).toBe(skill("feature.tpl"));
});

test("the feature template lint checks feature specs against is the one gg scaffold feature uses", () => {
  expect(LINT_FEATURE_TEMPLATE).toBe(FEATURE_TEMPLATE);
});

test("lint shows each fix and applies the accepted ones, without the agent", async () => {
  const [agent, root] = [lintingAgent(SUGGESTED), project()];
  expect(await lintWithAgent(agent, root, "yn")).toEqual({ code: 0, out: shown(1, 1, 0), err: "" });
  expect(spec(root)).toBe("- 1 ONE\n- 2 two\n- 3 three\n");
  expect(agent.tasks).toHaveLength(1);
  expect(await lintWith(SUGGESTED, root, "ny")).toMatchObject({ code: 0 });
  expect(spec(root)).toBe("- 1 ONE\n- 2 two\n");
});

test("lint rejects fixes left when input ends", async () => {
  const root = project();
  expect(await lintWith(SUGGESTED, root, "y")).toMatchObject({ code: 0, out: shown(1, 1, 0) });
  expect(spec(root)).toBe("- 1 ONE\n- 2 two\n- 3 three\n");
});

test("lint without fixes says the specs pass", async () => {
  expect(await lintWith("[]", project(), "")).toEqual({ code: 0, out: passed(0), err: "" });
});

test("lint reads the agent's final message only, and shows no progress", async () => {
  expect(await lintWithAgent(lintingAgent("[]"), project(), "")).toEqual({ code: 0, out: passed(0), err: "" });
});

test("lint with verbose logs all output", async () => {
  const ran = await lintWithAgent(lintingAgent(" []\n"), project(), "", { verbose: true });
  expect(ran).toEqual({ code: 0, out: `[]\n${passed(0)}`, err: "thinking ...\nreading 1 file ...\n" });
});

test("lint without --fix lists the items it flags, without their fixes, and fails", async () => {
  const root = specsProject();
  lock.add(root, "specs/a.md", "1");
  const ran = await lintWithAgent(lintingAgent(SPECS_SUGGESTED), root, "yy", { fix: false });
  const listed = "\n  # specs/a.md 1 fails lint\n  - 1 one\n\n  # specs/a.md 3 fails lint\n  - 3 three\n";
  expect(ran).toEqual({
    code: 1,
    out: `\n${lint.FOUND}${listed}\n${lint.summary(0, 0, 1)}`,
    err: "gg: 2 specs fail lint: run `gg lint --fix` to fix them\n",
  });
  expect(spec(root, "specs/a.md")).toBe("- 1 one\n- 2 two\n- 3 three\n");
  expect(locked(root)).toEqual(["2"]);
});

test("lint without --fix passes when it flags nothing, and shows an item that is not there as not found", async () => {
  const root = specsProject();
  expect(await lintWithAgent(lintingAgent("[]"), root, "", { fix: false })).toEqual({ code: 0, out: passed(0), err: "" });
  expect(locked(root)).toEqual(["1", "2", "3"]);
  const missing = JSON.stringify([{ specFile: "../b.md", specNumber: "1", suggestedFix: "" }]);
  const ran = await lintWithAgent(lintingAgent(missing), root, "", { fix: false });
  expect(ran.code).toBe(1);
  expect(ran.out).toContain("  # ../b.md 1 fails lint\n  (not found)\n");
});

test("lint without --fix fails when the lockfile cannot be written", async () => {
  const root = specsProject();
  mkdirSync(join(root, lock.FILE));
  const ran = await lintWithAgent(lintingAgent("[]"), root, "", { fix: false });
  expect(ran.code).toBe(1);
  expect(ran.err).toStartWith("gg: failed to write specs.lock: ");
});

/** A project directory whose specs hold three items. */
function specsProject(): string {
  const root = tempDir();
  mkdirSync(join(root, "specs"));
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n- 2 two\n- 3 three\n");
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

/** Lint output suggesting `suggested` for item 1 of specs/a.md. */
function suggesting(suggested: string): string {
  return JSON.stringify([{ specFile: "specs/a.md", specNumber: "1", suggestedFix: suggested }]);
}

const SPECS_SUGGESTED = SUGGESTED.replaceAll('"a.md"', '"specs/a.md"');

test("lint adds every drifted item when it suggests no fix", async () => {
  const root = specsProject();
  lock.add(root, "specs/a.md", "2");
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n- 2 TWO\n- 3 three\n");
  expect(await lintWith("[]", root, "")).toMatchObject({ code: 0, err: "" });
  expect(locked(root)).toEqual(["1", "2", "3"]);
  expect(lock.drift(root)).toEqual([]);
});

test("lint adds an accepted item and removes a rejected one", async () => {
  const root = lockedProject();
  const before = lock.entries(root);
  const ran = await lintWith(SPECS_SUGGESTED, root, "yn");
  expect(ran).toEqual({ code: 0, out: shown(1, 1, 3).replaceAll("a.md", "specs/a.md"), err: "" });
  expect(locked(root)).toEqual(["1", "2"]);
  const after = lock.entries(root);
  expect(after[0]).not.toEqual(before[0]);
  expect(after[1]).toEqual(before[1]);
  expect(lock.locked(root)).toBe(2);
});

test("lint removes a deleted item from the lockfile", async () => {
  const root = lockedProject();
  expect(await lintWith(SPECS_SUGGESTED, root, "ny")).toMatchObject({ code: 0, err: "" });
  expect(locked(root)).toEqual(["2"]);
});

test("lint leaves an item the lockfile does not hold out of it when rejected", async () => {
  const root = specsProject();
  expect(await lintWith(suggesting("- 1 ONE"), root, "n")).toMatchObject({ code: 0, err: "" });
  expect(locked(root)).toEqual(["2", "3"]);
  expect(await lintWith(suggesting("- 1 ONE"), root, "y")).toMatchObject({ code: 0, err: "" });
  expect(locked(root)).toEqual(["1", "2", "3"]);
});

test("lint locks a renumbered item under its new number", async () => {
  const root = lockedProject();
  expect(await lintWith(suggesting("- 4 one"), root, "y")).toMatchObject({ code: 0, err: "" });
  expect(locked(root)).toEqual(["2", "3", "4"]);
  expect(await lintWith(suggesting("- 4 one"), root, "y")).toMatchObject({ code: 1, err: "gg: fix does not apply to specs/a.md 1\n" });
  expect(locked(root)).toEqual(["2", "3", "4"]);
});

test("lint removes an item whose accepted fix is not an item", async () => {
  const root = lockedProject();
  expect(await lintWith(suggesting("one"), root, "y")).toMatchObject({ code: 0, err: "" });
  expect(locked(root)).toEqual(["2", "3"]);
});

test("lint does not touch the lockfile when its output is not an array of fixes", async () => {
  const root = specsProject();
  const ran = await lintWith("FAIL\n", root, "yy");
  expect(ran).toMatchObject({ code: 1, out: "" });
  expect(ran.err).toStartWith("gg: invalid lint output: ");
  expect(existsSync(join(root, lock.FILE))).toBe(false);
});

test("lint fails when the lockfile cannot be written", async () => {
  const root = specsProject();
  mkdirSync(join(root, lock.FILE));
  const ran = await lintWith(suggesting("- 1 ONE"), root, "y");
  expect(ran.code).toBe(1);
  expect(ran.err).toStartWith("gg: failed to write specs.lock: ");
});

test("lint fails when an accepted fix does not apply", async () => {
  const root = project();
  writeFileSync(join(root, "a.md"), "changed\n");
  expect(await lintWith(SUGGESTED, root, "nn")).toMatchObject({ code: 0, err: "" });
  expect(await lintWith(SUGGESTED, root, "yn")).toMatchObject({ code: 1, err: "gg: fix does not apply to a.md 1\n" });
  expect(spec(root)).toBe("changed\n");
});

test("lint fails when the file is missing, cannot be written or is outside the project", async () => {
  const missing = await lintWith(SUGGESTED, tempDir(), "yy");
  expect(missing).toMatchObject({ code: 1, err: "gg: fix does not apply to a.md 1\ngg: fix does not apply to a.md 3\n" });

  const root = project();
  chmodSync(join(root, "a.md"), 0o444);
  expect(await lintWith(SUGGESTED, root, "yn")).toMatchObject({ code: 1, err: "gg: fix does not apply to a.md 1\n" });
  chmodSync(join(root, "a.md"), 0o644);

  mkdirSync(join(root, "sub"));
  const outside = await lintWith(SUGGESTED.replaceAll('"a.md"', '"../a.md"'), join(root, "sub"), "yy");
  expect(outside.code).toBe(1);
  expect(outside.err).toContain("gg: fix does not apply to ../a.md 1\n");
  expect(spec(root)).toBe("- 1 one\n- 2 two\n- 3 three\n");
});

test("lint runs the skill again when a run fails", async () => {
  const [agent, root] = [agentEnding({ failure: "boom" }, { output: "[]" }), project()];
  expect(await lintWithAgent(agent, root, "")).toEqual({ code: 0, out: passed(0), err: "" });
  expect(agent.tasks).toHaveLength(2);
});

test("lint fails, without reviewing, when every run fails", async () => {
  const root = project();
  const agent = agentEnding(...Array.from({ length: LINT_RUNS + 1 }, () => ({ failure: "boom", output: SUGGESTED })));
  expect(await lintWithAgent(agent, root, "yy")).toEqual({ code: 1, out: "", err: "gg: failed to lint: boom\n" });
  expect(agent.tasks).toHaveLength(LINT_RUNS);
  expect(spec(root)).toBe("- 1 one\n- 2 two\n- 3 three\n");
});
