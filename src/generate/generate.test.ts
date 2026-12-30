import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { sink, tempDir } from "../../tests/unit/helpers";
import type { Agent, Task } from "../agent/agent";
import { GENERATE_PROTECTS } from "../hook/hook";
import { add } from "../state/lock";
import { instructions } from "../agent/agent";
import { CARRY_ON, changedSpecs, endsGenerating, GENERATE_SKILL, generate, ITEMS_TO_REMOVE, itemsToRemove, NO_SUMMARY, PROGRESS_ASK, PROGRESS_SECONDS, Report, showBlocks, showOverview, split, TESTS_TO_RUN, testsToRun } from "./generate";

const SUMMARY = "Generate: success. 1 specs generated.";

test("gg carries the generate skill as it is", () => {
  expect(instructions(GENERATE_SKILL)).toStartWith("# generate\n\nFlow: specs -> bdd -> src.");
  expect(GENERATE_SKILL).toBe(readFileSync(join(import.meta.dir, "skill/SKILL.md"), "utf8"));
});

/** What gg shows of the things the agent says, in turn. */
function shown(...said: string[]): string {
  let text = "";
  const report = new Report((more) => (text += more));
  said.forEach((each) => report.says(each));
  report.end();
  return text;
}

test("each line the agent says is a point, and the summary comes after the points", () => {
  expect(shown("one\nmore\n\n")).toBe("⏺ one\n⏺ more\n");
  expect(shown("one\n\n  two  \n\nthree")).toBe("⏺ one\n⏺ two\n⏺ three\n");
  expect(shown(" \n")).toBe("");
  expect(shown(SUMMARY)).toBe(`\n${SUMMARY}\n`);
  expect(shown(`one\n\n${SUMMARY}\n`)).toBe(`⏺ one\n\n${SUMMARY}\n`);
  expect(shown(`${SUMMARY}\nnot the last line`)).toBe(`⏺ ${SUMMARY}\n⏺ not the last line\n`);
});

const OVERVIEW = ">> making good progress, eta around 17 minutes.";
const UPDATE = showOverview(OVERVIEW);

test("a progress overview is shown under a heading, between empty lines", () => {
  expect(UPDATE).toBe(`${"=".repeat(30)}\nprogress update\n${"=".repeat(30)}\n${OVERVIEW}\n`);
  expect(shown("one", OVERVIEW, "two")).toBe(`⏺ one\n\n${UPDATE}\n⏺ two\n`);
  expect(shown(`one\n${OVERVIEW}\ntwo`)).toBe(`⏺ one\n\n${UPDATE}\n⏺ two\n`);
  expect(shown(OVERVIEW, "one")).toBe(`${UPDATE}\n⏺ one\n`);
  expect(shown("one", OVERVIEW, SUMMARY)).toBe(`⏺ one\n\n${UPDATE}\n${SUMMARY}\n`);
  expect(shown(OVERVIEW, OVERVIEW)).toBe(`${UPDATE}\n${UPDATE}`);
});

test("the agent may not end generating with a progress overview", () => {
  expect(PROGRESS_SECONDS).toBe(300);
  expect(PROGRESS_ASK).toContain("one line starting with `>> `");
  expect(endsGenerating(`one\n  ${OVERVIEW}  \n`)).toBe(CARRY_ON);
  expect(endsGenerating(SUMMARY)).toBeUndefined();
  expect(endsGenerating("")).toBeUndefined();
});

const CONFLICT = [
  "# conflict",
  "specs/plan/plan.md:14 1.9 locks every item",
  "specs/state/ls/ls.md:9   1.3   lists an item as added",
  "why: 1.9 locks items without `gg state add`.",
  "failing: tests/bdd/features/state/ls/ls.feature: gg state ls lists added items",
];
const UNSATISFIABLE = ["# unsatisfiable", "specs/apply/apply.md:11 1.4 outputs as per `./output.tpl`", "why: no failure case."];
const FAILURE = "Generate: failure. 1 specs generated, 3 files changed, 41 scenarios passed, 2 failed, 3 iterations.";

test("a heading the agent says starts a block of the lines after it, up to the next heading", () => {
  expect(split(`one\n${CONFLICT.join("\n")}\n\n${UNSATISFIABLE.join("\n")}\n${FAILURE}`)).toEqual({
    points: ["one"],
    blocks: [CONFLICT, UNSATISFIABLE],
    summary: FAILURE,
  });
  expect(split("one")).toEqual({ points: ["one"], blocks: [], summary: undefined });
});

test("blocks are indented after an empty line, the locations and numbers of their items in columns", () => {
  expect(showBlocks([])).toBe("");
  expect(showBlocks([["# blocker", "nix is not installed"]])).toBe("\n  # blocker\n  nix is not installed\n");
  expect(showBlocks([CONFLICT, UNSATISFIABLE])).toBe(
    [
      "",
      "  # conflict",
      "  specs/plan/plan.md:14      1.9  locks every item",
      "  specs/state/ls/ls.md:9     1.3  lists an item as added",
      "  why: 1.9 locks items without `gg state add`.",
      "  failing: tests/bdd/features/state/ls/ls.feature: gg state ls lists added items",
      "",
      "  # unsatisfiable",
      "  specs/apply/apply.md:11    1.4  outputs as per `./output.tpl`",
      "  why: no failure case.",
      "",
    ].join("\n"),
  );
});

test("the blocks the agent reports are shown after its points, before its summary, which fails the run", () => {
  const report = new Report(() => {});
  report.says(`one\n${SUMMARY}`);
  expect(report.failed).toBe(false);
  expect(shown("one", CONFLICT.join("\n"), "two", UNSATISFIABLE.join("\n"), FAILURE)).toBe(
    `⏺ one\n⏺ two\n${showBlocks([CONFLICT, UNSATISFIABLE])}\n${FAILURE}\n`,
  );
  expect(shown(CONFLICT.join("\n"))).toBe(showBlocks([CONFLICT]));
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

async function run(agent: Agent, root: string, flags: { force?: boolean; verbose?: boolean; progressSeconds?: number; needsSummary?: boolean } = {}) {
  const [out, err] = [sink(), sink()];
  const options = { force: flags.force ?? false, verbose: flags.verbose ?? false, model: "fake/fake", agentDir: "/pi", progressSeconds: flags.progressSeconds, needsSummary: flags.needsSummary };
  const code = await generate(agent, root, options, out.write, err.write);
  return { code, out: out.text(), err: err.text() };
}

test("generate gives the agent the generate skill and outputs what it says as points", async () => {
  const [agent, root] = [agentSaying(["one", SUMMARY]), tempDir()];
  expect(await run(agent, root)).toEqual({ code: 0, out: `⏺ one\n\n${SUMMARY}\n`, err: "" });
  const progress = { every: PROGRESS_SECONDS * 1000, ask: PROGRESS_ASK };
  const prompt = `${instructions(GENERATE_SKILL)}\n\n${testsToRun({ full: false, changed: [] })}`;
  const task = { cwd: root, prompt, model: "fake/fake", agentDir: "/pi", protects: GENERATE_PROTECTS, reverts: GENERATE_PROTECTS, check: endsGenerating, progress };
  expect(agent.tasks).toEqual([task]);
});

test("generate asks the agent for a progress overview as often as it is told", async () => {
  const agent = agentSaying([OVERVIEW, SUMMARY]);
  expect(await run(agent, tempDir(), { progressSeconds: 2 })).toEqual({ code: 0, out: `${UPDATE}\n${SUMMARY}\n`, err: "" });
  expect(agent.tasks[0]?.progress).toEqual({ every: 2000, ask: PROGRESS_ASK });
});

test("generate with verbose logs what the agent does", async () => {
  const ran = await run(agentSaying(["done"]), tempDir(), { verbose: true });
  expect(ran).toEqual({ code: 0, out: "⏺ done\n", err: "thinking ...\nreading 1 file ...\rreading 2 files ...\nbash(git status) ...\n" });
});

test("generate fails when the agent fails, showing the blocks it reported", async () => {
  const ran = await run(agentSaying(["one"], "boom"), tempDir());
  expect(ran).toEqual({ code: 1, out: "⏺ one\n", err: "gg: failed to generate: boom\n" });
  const blocked = await run(agentSaying(["one", UNSATISFIABLE.join("\n")], "boom"), tempDir());
  expect(blocked).toEqual({ code: 1, out: `⏺ one\n${showBlocks([UNSATISFIABLE])}`, err: "gg: failed to generate: boom\n" });
});

test("generate fails when the agent's summary says it failed", async () => {
  const ran = await run(agentSaying(["one", `${UNSATISFIABLE.join("\n")}\n${FAILURE}`]), tempDir());
  expect(ran).toEqual({ code: 1, out: `⏺ one\n${showBlocks([UNSATISFIABLE])}\n${FAILURE}\n`, err: "" });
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

test("the agent is told to run every test with the full regression suite, else only the tests of the changed specs", () => {
  expect(changedSpecs([{ file: "specs/b.md" }, { file: "specs/a.md" }, { file: "specs/b.md" }])).toEqual(["specs/a.md", "specs/b.md"]);
  expect(testsToRun({ full: true, changed: ["specs/a.md"] })).toStartWith(`${TESTS_TO_RUN}\n\nThe full regression suite`);
  expect(testsToRun({ full: false, changed: ["specs/a.md", "specs/b.md"] })).toEndWith("The changed specs:\n\n- specs/a.md\n- specs/b.md");
  expect(testsToRun({ full: false, changed: [] })).toContain("those git shows changed since the last commit");
});

test("generate, given no scope, runs only the tests of the specs with planned or removed items, and has the removed items' code removed", async () => {
  const root = project();
  writeFileSync(join(root, "specs/b.md"), "- 1 one\n");
  writeFileSync(join(root, "tests/bdd/features/b.feature"), "Feature: b\n");
  add(root, "specs/b.md", "1");
  writeFileSync(join(root, "specs/b.md"), "");
  const agent = agentSaying([SUMMARY]);
  expect(await run(agent, root, { force: true })).toMatchObject({ code: 0 });
  expect(agent.tasks[0]?.prompt).toEndWith(`The changed specs:\n\n- specs/b.md${itemsToRemove([{ file: "specs/b.md", number: "1" }])}`);
});

// spec: cli-apply-apply-1.15
test("the removed items are listed by their id, for the generate skill to remove their code", () => {
  expect(itemsToRemove([])).toBe("");
  const listed = itemsToRemove([{ file: "specs/cli/plan/plan.md", number: "1.6" }]);
  expect(listed).toStartWith(`\n\n${ITEMS_TO_REMOVE}\n\n`);
  expect(listed).toEndWith(":\n\n- cli-plan-plan-1.6 (specs/cli/plan/plan.md 1.6)");
});

test("generate, when it needs the summary line, fails when the agent ends without it", async () => {
  expect(await run(agentSaying(["done"]), tempDir(), { needsSummary: true })).toEqual({ code: 1, out: "⏺ done\n", err: `gg: failed to generate: ${NO_SUMMARY}\n` });
  expect(await run(agentSaying(["done", SUMMARY]), tempDir(), { needsSummary: true })).toEqual({ code: 0, out: `⏺ done\n\n${SUMMARY}\n`, err: "" });
  expect(await run(agentSaying(["done"]), tempDir())).toMatchObject({ code: 0 });
});
