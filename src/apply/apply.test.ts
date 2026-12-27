import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { pressed, sink, tempDir } from "../../tests/unit/helpers";
import { type Agent, type Done, instructions, type Task } from "../agent/agent";
import { GENERATE_SKILL } from "../generate/generate";
import { Keys, planPrompt } from "../plan/plan";
import * as lock from "../state/lock";
import { apply } from "./apply";

/** An agent whose runs end, in turn, as `runs` says, each after saying its output. */
function agentEnding(...runs: Partial<Done>[]): Agent & { tasks: Task[] } {
  const tasks: Task[] = [];
  const agent: Agent = async (task, watcher) => {
    const done = { failure: undefined, output: "done", ...runs[tasks.length] };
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
  writeFileSync(join(root, "tests/bdd/features/a.feature"), "Feature: a\n");
  return root;
}

async function run(agent: Agent, root: string, keys: string, flags: { force?: boolean; verbose?: boolean } = {}) {
  const [out, err, pressedKeys] = [sink(), sink(), new Keys(pressed(keys))];
  const options = { force: flags.force ?? false, verbose: flags.verbose ?? false, model: "fake/fake", agentDir: "/pi" };
  const code = await apply(agent, root, options, pressedKeys, out.write, err.write);
  await pressedKeys.close();
  return { code, out: out.text(), err: err.text() };
}

const FIX = JSON.stringify([{ specFile: "specs/a.md", specNumber: "1", suggestedFix: "- 1 ONE" }]);

test("apply plans with --fix when specs are added or modified, then generates once plan has completed", async () => {
  const [agent, root] = [agentEnding({ output: FIX }, { output: "done" }), project()];
  const ran = await run(agent, root, "y");
  expect(ran.code).toBe(0);
  expect(ran.err).toBe("");
  expect(ran.out).toContain("Accept? (y/n/a) ");
  expect(ran.out).toEndWith("Lint: 1 changed, 0 rejected, 0 previously passing (ignored).\n⏺ done\n");
  expect(readFileSync(join(root, "specs/a.md"), "utf8")).toBe("- 1 ONE\n- 2 two\n");
  expect(agent.tasks.map((task) => task.prompt)).toEqual([planPrompt(), instructions(GENERATE_SKILL)]);
  expect(agent.tasks).toMatchObject([
    { cwd: root, model: "fake/fake", agentDir: "/pi" },
    { cwd: root, model: "fake/fake", agentDir: "/pi" },
  ]);
});

test("apply only generates when no spec is added or modified", async () => {
  const [agent, root] = [agentEnding({ output: "done" }), project()];
  lock.add(root, "specs/a.md", "1");
  lock.add(root, "specs/a.md", "2");
  expect(await run(agent, root, "")).toEqual({ code: 0, out: "⏺ done\n", err: "" });
  expect(agent.tasks.map((task) => task.prompt)).toEqual([instructions(GENERATE_SKILL)]);
});

test("apply refuses to generate while a rejected fix leaves a plan change outstanding, unless forced", async () => {
  const [agent, root] = [agentEnding({ output: FIX }), project()];
  const ran = await run(agent, root, "n");
  expect(ran.code).toBe(1);
  expect(ran.err).toStartWith("gg: refusing to generate");
  expect(agent.tasks).toHaveLength(1);
  const forced = agentEnding({ output: FIX }, { output: "done" });
  expect(await run(forced, project(), "n", { force: true })).toMatchObject({ code: 0, err: "" });
  expect(forced.tasks.map((task) => task.prompt)).toEqual([planPrompt(), instructions(GENERATE_SKILL)]);
});

test("apply with verbose logs all output of planning and generating", async () => {
  const ran = await run(agentEnding({ output: "[]" }, { output: "done" }), project(), "", { verbose: true });
  expect(ran.code).toBe(0);
  expect(ran.out).toStartWith("[]\n");
  expect(ran.out).toEndWith("⏺ done\n");
  expect(ran.err).toBe("thinking ...\nthinking ...\n");
});

test("apply does not generate when plan fails", async () => {
  const agent = agentEnding({ failure: "boom" }, { failure: "boom" }, { failure: "boom" });
  const ran = await run(agent, project(), "");
  expect(ran).toEqual({ code: 1, out: "", err: "gg: failed to plan: boom\n" });
  expect(agent.tasks.map((task) => task.prompt)).not.toContain(instructions(GENERATE_SKILL));
});

test("apply --force generates even when plan fails", async () => {
  const agent = agentEnding({ failure: "boom" }, { failure: "boom" }, { failure: "boom" }, { output: "done" });
  const ran = await run(agent, project(), "", { force: true });
  expect(ran).toEqual({ code: 0, out: "⏺ done\n", err: "gg: failed to plan: boom\n" });
  expect(agent.tasks.map((task) => task.prompt)).toEqual([planPrompt(), planPrompt(), planPrompt(), instructions(GENERATE_SKILL)]);
});
