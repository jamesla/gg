import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { pressed, sink, tempDir } from "../../tests/unit/helpers";
import { type Agent, type Done, instructions, type Task } from "../agent/agent";
import { GENERATE_SKILL, itemsToRemove, testsToRun } from "../generate/generate";
import type { Notify, Status } from "../herdr/herdr";
import { Keys, planPrompt } from "../plan/plan";
import * as lock from "../state/lock";
import { apply, finish } from "./apply";

/** An agent whose runs end, in turn, as `runs` says, each after saying its output. */
function agentEnding(...runs: Partial<Done>[]): Agent & { tasks: Task[] } {
  const tasks: Task[] = [];
  const agent: Agent = async (task, watcher) => {
    const done = { failure: undefined, output: DONE, ...runs[tasks.length] };
    tasks.push(task);
    watcher.thinking();
    watcher.says(done.output);
    return done;
  };
  return Object.assign(agent, { tasks });
}

/** A project directory whose specs hold two items, in a spec a bdd covers. */
function project(): string {
  const root = tempDir();
  mkdirSync(join(root, "specs"));
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n- 2 two\n");
  mkdirSync(join(root, "tests/bdd/features"), { recursive: true });
  // A scenario for each item, so that plan has none to add. spec: cli-plan-plan-1.22
  writeFileSync(join(root, "tests/bdd/features/a.feature"), "Feature: a\n\n  @a-1\n  Scenario: one\n\n  @a-2\n  Scenario: two\n");
  return root;
}

/** The prompt of the generate skill, running the tests of the `changed` specs, or, `full`, every test. */
function generatePrompt(changed: string[] = ["specs/a.md"], full = false): string {
  return `${instructions(GENERATE_SKILL)}\n\n${testsToRun({ full, changed })}`;
}

async function run(agent: Agent, root: string, keys: string, flags: { force?: boolean; verbose?: boolean; fullRegressionSuite?: boolean; notify?: Notify } = {}) {
  const [out, err, pressedKeys] = [sink(), sink(), new Keys(pressed(keys))];
  const options = { force: flags.force ?? false, verbose: flags.verbose ?? false, model: "fake/fake", agentDir: "/pi", fullRegressionSuite: flags.fullRegressionSuite, notify: flags.notify };
  const code = await apply(agent, root, options, pressedKeys, out.write, err.write);
  await pressedKeys.close();
  return { code, out: out.text(), err: err.text() };
}

/** A reference's marker, kept out of this file's text so that its fixtures are not references of gg's own src. */
const SPEC = ["spec", ":"].join("");

/** The summary line the generate skill ends with when it succeeds. */
const DONE = "Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.";

const FIX = JSON.stringify([{ specFile: "specs/a.md", specNumber: "1", suggestedFix: "- 1 ONE" }]);

test("apply plans with --fix when specs are added or modified, then generates once plan has completed", async () => {
  const [agent, root] = [agentEnding({ output: FIX }, { output: DONE }), project()];
  const ran = await run(agent, root, "y");
  expect(ran.code).toBe(0);
  expect(ran.err).toBe("");
  expect(ran.out).toContain("Accept? (y/n/a) ");
  expect(ran.out).toEndWith(`Lint: 1 changed, 0 rejected, 0 previously passing (ignored).\n\n${DONE}\n`);
  expect(readFileSync(join(root, "specs/a.md"), "utf8")).toBe("- 1 ONE\n- 2 two\n");
  expect(agent.tasks.map((task) => task.prompt)).toEqual([planPrompt(), generatePrompt()]);
  expect(agent.tasks).toMatchObject([
    { cwd: root, model: "fake/fake", agentDir: "/pi" },
    { cwd: root, model: "fake/fake", agentDir: "/pi" },
  ]);
});

test("apply tells herdr gg needs input while plan asks to accept or reject a fix, and working again once answered", async () => {
  // spec: herdr-integration-herdr-integration-1.6
  for (const key of ["y", "n"]) {
    const told: Status[] = [];
    const [agent, root] = [agentEnding({ output: FIX }, { output: DONE }), project()];
    await run(agent, root, key, { force: true, notify: (status) => void told.push(status) });
    expect(told).toEqual(["needs input", "working"]);
  }
});

test("apply only generates when no spec is added or modified, then marks the planned items applied", async () => {
  const [agent, root] = [agentEnding({ output: DONE }), project()];
  lock.add(root, "specs/a.md", "1");
  lock.add(root, "specs/a.md", "2");
  expect(await run(agent, root, "")).toEqual({ code: 0, out: `\n${DONE}\n`, err: "" });
  expect(agent.tasks.map((task) => task.prompt)).toEqual([generatePrompt()]);
  expect(lock.states(root).map(({ state }) => state)).toEqual(["applied", "applied"]);
  const again = agentEnding({ output: DONE });
  expect(await run(again, root, "")).toMatchObject({ code: 0, err: "" });
  expect(again.tasks.map((task) => task.prompt)).toEqual([generatePrompt([])]);
});

// spec: cli-apply-apply-1.14
test("apply leaves the planned items planned when generating fails", async () => {
  const root = project();
  lock.add(root, "specs/a.md", "1");
  lock.add(root, "specs/a.md", "2");
  const failed = "Generate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 1 iterations.";
  expect(await run(agentEnding({ output: failed }), root, "")).toMatchObject({ code: 1 });
  expect(lock.states(root).map(({ state }) => state)).toEqual(["planned", "planned"]);
});

// spec: cli-apply-apply-1.15
test("apply has the code of each removed item removed, then removes it from the lockfile", async () => {
  const root = project();
  lock.add(root, "specs/a.md", "1", undefined, true);
  lock.add(root, "specs/a.md", "2", undefined, true);
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/a.ts"), `// ${SPEC} a-1, a-2\n`);
  const agent: Agent & { tasks: Task[] } = Object.assign(
    async (task: Task, watcher: Parameters<Agent>[1]) => {
      agent.tasks.push(task);
      writeFileSync(join(root, "src/a.ts"), `// ${SPEC} a-1\n`);
      watcher.says(DONE);
      return { failure: undefined, output: DONE };
    },
    { tasks: [] as Task[] },
  );
  expect(await run(agent, root, "")).toMatchObject({ code: 0, err: "" });
  expect(agent.tasks[0]?.prompt).toBe(`${generatePrompt()}${itemsToRemove([{ file: "specs/a.md", number: "2" }])}`);
  expect(lock.states(root).map(({ item, state }) => `${item.number} ${state}`)).toEqual(["1 applied"]);
});

// spec: cli-apply-apply-1.15, cli-apply-apply-1.16
test("apply fails when src still references a removed item, or one neither in the specs nor removed", async () => {
  const root = project();
  lock.add(root, "specs/a.md", "1");
  lock.add(root, "specs/a.md", "2");
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/a.ts"), `// ${SPEC} a-1, a-2\n`);
  expect(await run(agentEnding({ output: DONE }), root, "")).toMatchObject({ code: 1, err: "gg: src still references removed spec items: a-2 (src/a.ts)\n" });
  expect(lock.states(root).map(({ item, state }) => `${item.number} ${state}`)).toEqual(["1 planned", "2 removed"]);
  writeFileSync(join(root, "src/a.ts"), `// ${SPEC} a-1, a-3\n`);
  const stray = "gg: src references spec items that are neither in the specs nor removed: a-3 (src/a.ts)\n";
  expect(await run(agentEnding({ output: DONE }), root, "")).toMatchObject({ code: 1, err: stray });
  expect(lock.states(root).map(({ item, state }) => `${item.number} ${state}`)).toEqual(["1 planned", "2 removed"]);
});

test("apply fails when it cannot record what it applied", () => {
  const root = project();
  lock.add(root, "specs/a.md", "1");
  const toApply = lock.planned(root);
  rmSync(join(root, lock.FILE));
  mkdirSync(join(root, lock.FILE));
  const err = sink();
  expect(finish(root, toApply, [], err.write)).toBe(1);
  expect(err.text()).toStartWith("gg: failed to write specs.lock: ");
});

test("apply refuses to generate while a rejected fix leaves a plan change outstanding, unless forced", async () => {
  const [agent, root] = [agentEnding({ output: FIX }), project()];
  const ran = await run(agent, root, "n");
  expect(ran.code).toBe(1);
  expect(ran.err).toStartWith("gg: refusing to generate");
  expect(agent.tasks).toHaveLength(1);
  const forced = agentEnding({ output: FIX }, { output: DONE });
  expect(await run(forced, project(), "n", { force: true })).toMatchObject({ code: 0, err: "" });
  expect(forced.tasks.map((task) => task.prompt)).toEqual([planPrompt(), generatePrompt()]);
});

test("apply with verbose logs all output of planning and generating", async () => {
  const ran = await run(agentEnding({ output: "[]" }, { output: DONE }), project(), "", { verbose: true });
  expect(ran.code).toBe(0);
  expect(ran.out).toStartWith("[]\n");
  expect(ran.out).toEndWith(`\n${DONE}\n`);
  expect(ran.err).toBe("thinking ...\nthinking ...\n");
});

test("apply does not generate when plan fails", async () => {
  const agent = agentEnding({ failure: "boom" }, { failure: "boom" }, { failure: "boom" });
  const ran = await run(agent, project(), "");
  expect(ran).toEqual({ code: 1, out: "", err: "gg: failed to plan: boom\n" });
  expect(agent.tasks.map((task) => task.prompt)).not.toContain(generatePrompt());
});

test("apply --force generates even when plan fails", async () => {
  const agent = agentEnding({ failure: "boom" }, { failure: "boom" }, { failure: "boom" }, { output: DONE });
  const ran = await run(agent, project(), "", { force: true });
  expect(ran).toEqual({ code: 0, out: `\n${DONE}\n`, err: "gg: failed to plan: boom\n" });
  expect(agent.tasks.map((task) => task.prompt)).toEqual([planPrompt(), planPrompt(), planPrompt(), generatePrompt([])]);
});

test("apply runs only the tests of the specs with planned or removed items, unless asked for the full regression suite", async () => {
  const root = project();
  writeFileSync(join(root, "specs/b.md"), "- 1 one\n");
  writeFileSync(join(root, "tests/bdd/features/b.feature"), "Feature: b\n");
  lock.add(root, "specs/b.md", "1", undefined, true);
  const agent = agentEnding({ output: "[]" }, { output: DONE });
  expect(await run(agent, root, "")).toMatchObject({ code: 0, err: "" });
  expect(agent.tasks[1]?.prompt).toBe(generatePrompt(["specs/a.md"]));
  const full = agentEnding({ output: "[]" }, { output: DONE });
  expect(await run(full, project(), "", { fullRegressionSuite: true })).toMatchObject({ code: 0, err: "" });
  expect(full.tasks[1]?.prompt).toBe(generatePrompt([], true));
});

test("apply fails when the generate skill ends without its summary line", async () => {
  const ran = await run(agentEnding({ output: "[]" }, { output: "done" }), project(), "");
  expect(ran).toMatchObject({ code: 1, err: "gg: failed to generate: the generate skill ended without its summary line\n" });
  expect(ran.out).toEndWith("⏺ done\n");
});
