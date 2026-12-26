import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { sink, tempDir } from "../../tests/unit/helpers";
import type { Agent, Task } from "../agent/agent";
import { GENERATE_PROTECTS } from "../hook/hook";
import { add } from "../state/lock";
import { instructions } from "../agent/agent";
import { GENERATE_SKILL, generate, point } from "./generate";

const SUMMARY = "Generate: success. 1 specs generated.";

test("gg carries the generate skill as it is", () => {
  expect(instructions(GENERATE_SKILL)).toStartWith("# generate\n\nFlow: specs -> bdd -> src.");
  expect(GENERATE_SKILL).toBe(readFileSync(join(import.meta.dir, "skill/SKILL.md"), "utf8"));
});

test("each line the agent says is a point, and the summary comes after the points", () => {
  expect(point("one\nmore\n\n")).toBe("⏺ one\n⏺ more\n");
  expect(point("one\n\n  two  \n\nthree")).toBe("⏺ one\n⏺ two\n⏺ three\n");
  expect(point(" \n")).toBe("");
  expect(point(SUMMARY)).toBe(`\n${SUMMARY}\n`);
  expect(point(`one\n\n${SUMMARY}\n`)).toBe(`⏺ one\n\n${SUMMARY}\n`);
  expect(point(`${SUMMARY}\nnot the last line`)).toBe(`⏺ ${SUMMARY}\n⏺ not the last line\n`);
});

/** An agent that thinks, reads two files, runs a command and says `said`, then ends with `failure`. */
function agentSaying(said: string[], failure?: string): Agent & { tasks: Task[] } {
  const tasks: Task[] = [];
  const agent: Agent = async (task, watcher) => {
    tasks.push(task);
    watcher.thinking();
    watcher.tool("read", { path: "a" });
    watcher.tool("read", { path: "b" });
    watcher.tool("bash", { command: "git status" });
    said.forEach((text) => watcher.says(text));
    return { failure, output: said[said.length - 1] ?? "" };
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

async function run(agent: Agent, root: string, flags: { force?: boolean; verbose?: boolean } = {}) {
  const [out, err] = [sink(), sink()];
  const options = { force: flags.force ?? false, verbose: flags.verbose ?? false, model: "fake/fake", agentDir: "/pi" };
  const code = await generate(agent, root, options, out.write, err.write);
  return { code, out: out.text(), err: err.text() };
}

test("generate gives the agent the generate skill and outputs what it says as points", async () => {
  const [agent, root] = [agentSaying(["one", SUMMARY]), tempDir()];
  expect(await run(agent, root)).toEqual({ code: 0, out: `⏺ one\n\n${SUMMARY}\n`, err: "" });
  expect(agent.tasks).toEqual([{ cwd: root, prompt: instructions(GENERATE_SKILL), model: "fake/fake", agentDir: "/pi", protects: GENERATE_PROTECTS }]);
});

test("generate with verbose logs what the agent does", async () => {
  const ran = await run(agentSaying(["done"]), tempDir(), { verbose: true });
  expect(ran).toEqual({ code: 0, out: "⏺ done\n", err: "thinking ...\nreading 1 file ...\rreading 2 files ...\nbash(git status) ...\n" });
});

test("generate fails when the agent fails", async () => {
  const ran = await run(agentSaying(["one"], "boom"), tempDir());
  expect(ran).toEqual({ code: 1, out: "⏺ one\n", err: "gg: failed to generate: boom\n" });
});

test("generate refuses while specs are added or modified, unless forced", async () => {
  const [agent, root] = [agentSaying(["done"]), project()];
  add(root, "specs/a.md", "1");
  const why = "gg: refusing to generate: 1 added or modified specs have not passed plan (see `gg state ls`). Run `gg plan --fix` first.\n";
  expect(await run(agent, root)).toEqual({ code: 1, out: "", err: why });
  expect(agent.tasks).toEqual([]);
  expect(await run(agent, root, { force: true })).toMatchObject({ code: 0, out: "⏺ done\n" });
  add(root, "specs/a.md", "2");
  expect(await run(agent, root)).toMatchObject({ code: 0, out: "⏺ done\n" });
});

test("generate refuses to generate any code while a spec is missing a bdd, even when forced", async () => {
  const [agent, root] = [agentSaying(["done"]), project()];
  add(root, "specs/a.md", "1");
  add(root, "specs/a.md", "2");
  mkdirSync(join(root, "specs/b"));
  writeFileSync(join(root, "specs/b/b.md"), "- 1 b\n");
  const why = "gg: refusing to generate: 1 specs are missing a bdd (specs/b/b.md). Run `gg plan` first.\n";
  expect(await run(agent, root)).toEqual({ code: 1, out: "", err: why });
  expect(await run(agent, root, { force: true })).toEqual({ code: 1, out: "", err: why });
  expect(agent.tasks).toEqual([]);
});
