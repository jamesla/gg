import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { pressed, sink, tempDir } from "../../tests/unit/helpers";
import type { Agent, Done, Task } from "../agent/agent";
import { GENERATE_SKILL, instructions } from "../generate/generate";
import { Keys, lintPrompt } from "../lint/lint";
import { apply } from "./apply";

/** An agent whose runs end, in turn, as `runs` says, each after saying its output. */
function agentEnding(...runs: Partial<Done>[]): Agent & { tasks: Task[] } {
  const tasks: Task[] = [];
  const agent: Agent = async (task, watcher) => {
    const done = { failure: undefined, output: "done", ...runs[tasks.length] };
    tasks.push(task);
    watcher.says(done.output);
    return done;
  };
  return Object.assign(agent, { tasks });
}

/** A project directory whose specs hold two items. */
function project(): string {
  const root = tempDir();
  mkdirSync(join(root, "specs"));
  writeFileSync(join(root, "specs/a.md"), "- 1 one\n- 2 two\n");
  return root;
}

async function run(agent: Agent, root: string, keys: string) {
  const [out, err, pressedKeys] = [sink(), sink(), new Keys(pressed(keys))];
  const code = await apply(agent, root, { model: "fake/fake", agentDir: "/pi" }, pressedKeys, out.write, err.write);
  await pressedKeys.close();
  return { code, out: out.text(), err: err.text() };
}

const FIX = JSON.stringify([{ specFile: "specs/a.md", specNumber: "1", suggestedFix: "- 1 ONE" }]);

test("apply lints with --fix, then generates once lint has completed", async () => {
  const [agent, root] = [agentEnding({ output: FIX }, { output: "done" }), project()];
  const ran = await run(agent, root, "y");
  expect(ran.code).toBe(0);
  expect(ran.err).toBe("");
  expect(ran.out).toContain("Accept? (y/n) ");
  expect(ran.out).toEndWith("Lint: 1 changed, 0 rejected, 0 previously passing (ignored).\n⏺ done\n");
  expect(readFileSync(join(root, "specs/a.md"), "utf8")).toBe("- 1 ONE\n- 2 two\n");
  expect(agent.tasks.map((task) => task.prompt)).toEqual([lintPrompt(), instructions(GENERATE_SKILL)]);
  expect(agent.tasks).toMatchObject([
    { cwd: root, model: "fake/fake", agentDir: "/pi" },
    { cwd: root, model: "fake/fake", agentDir: "/pi" },
  ]);
});

test("apply runs generate as it is: it refuses while a rejected fix leaves a spec drifted", async () => {
  const [agent, root] = [agentEnding({ output: FIX }), project()];
  const ran = await run(agent, root, "n");
  expect(ran.code).toBe(1);
  expect(ran.err).toStartWith("gg: refusing to generate");
  expect(agent.tasks).toHaveLength(1);
});

test("apply does not generate when lint fails", async () => {
  const agent = agentEnding({ failure: "boom" }, { failure: "boom" }, { failure: "boom" });
  const ran = await run(agent, project(), "");
  expect(ran).toEqual({ code: 1, out: "", err: "gg: failed to lint: boom\n" });
  expect(agent.tasks.map((task) => task.prompt)).not.toContain(instructions(GENERATE_SKILL));
});
