// spec: cli-apply-apply-1.5, cli-apply-apply-1.10, cli-apply-apply-1.13
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pruneFeature, pruneTests } from "./prune.ts";
import { formatBlockers, formatSummary, isBlocker, messageLines, parseBlocker, parseSummary } from "./report.ts";
import { generatePrompt, reworkPrompt, STANDARDS } from "./prompts.ts";

test("reads and writes the summary line", () => {
  const line = "Generate: success. 1 specs generated, 2 files changed, 3 scenarios passed, 0 failed, 1 iterations.";
  const s = parseSummary(`done\n${line}`)!;
  expect(s).toEqual({ ok: true, specs: 1, files: 2, passed: 3, failed: 0, iterations: 1 });
  expect(formatSummary(s)).toBe(line);
  expect(parseSummary("no summary")).toBeUndefined();
  expect(parseSummary("Generate: failure. 1 spec generated, 1 file changed, 1 scenario passed, 1 failed, 1 iteration.")!.ok).toBe(false);
});

test("reads blockers and formats them for the user", () => {
  const text = "# conflict\nspecs/plan/plan.md:14 1.9 locks items\nspecs/state/ls/ls.md:9 1.3 lists\n\nwhy: they clash\nfailing: none";
  expect(isBlocker(text)).toBe(true);
  expect(isBlocker("all good")).toBe(false);
  const blocker = parseBlocker(text);
  expect(blocker).toEqual({ items: ["specs/plan/plan.md 1.9", "specs/state/ls/ls.md 1.3"], lines: ["they clash", "failing: none"] });
  expect(formatBlockers([])).toEqual([]);
  expect(formatBlockers([blocker])).toEqual([
    "1 spec needs you before this can pass:",
    "",
    "1. specs/plan/plan.md 1.9 and specs/state/ls/ls.md 1.3",
    "   they clash",
    "   failing: none",
    "",
    "Then run `gg plan` and `gg apply`.",
  ]);
  expect(formatBlockers([blocker, { items: [], lines: ["x"] }])[0]).toBe("2 specs need you before this can pass:");
  expect(formatBlockers([{ items: [], lines: [] }])[2]).toBe("1. gg apply");
});

test("shows agent messages as progress lines without the summary", () => {
  expect(messageLines("one\n\n>> overview\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.\nGenerate: maybe")).toEqual([
    "⏺ one",
    ">> overview",
  ]);
});

test("prompts hold the planned items and the coding standards", () => {
  const item = { file: "specs/demo/demo.md", number: "1.1", text: "says hello", path: "demo > 1. r", raw: "- 1.1 says hello", line: 4, heading: false, section: "r", parent: "1" };
  const prompt = generatePrompt([item], ["demo-demo-2.1"], ["specs/demo/demo.md"], false);
  expect(prompt).toContain("demo-demo-1.1 (specs/demo/demo.md:4) says hello");
  expect(prompt).toContain("- demo-demo-2.1");
  expect(prompt).toContain("those of specs/demo/demo.md");
  expect(generatePrompt([], [], [], true)).toContain("the full regression suite");
  expect(generatePrompt([], [], [], false)).toContain("no spec");
  for (const word of ["100% unit test coverage", "twelve-factor", "script", "./src", "./tests", "README", "options", "token", "progressive disclosure", "stub", "spec: ", "gg test"]) {
    expect(STANDARDS).toContain(word);
  }
  expect(reworkPrompt("  - fails")).toContain("  - fails");
  // spec: cli-apply-apply-1.16
  expect(reworkPrompt("x")).toContain("without weakening");
  expect(generatePrompt([], [], [], false)).toContain("without weakening what it asserts");
});

const FEATURE = `Feature: demo

  @demo-demo-1.1
  Scenario: one
    Given a step

  @demo-demo-2.1 @stubbed
  Scenario: two
    Given a step

  @demo-demo-1.2 @demo-demo-2.1
  Scenario Outline: three
    Given a step
`;

test("prunes the scenarios of removed items", () => {
  const pruned = pruneFeature(FEATURE, new Set(["demo-demo-2.1"]));
  expect(pruned).not.toContain("Scenario: two");
  expect(pruned).toContain("  @demo-demo-1.2\n  Scenario Outline: three");
  expect(pruneFeature(FEATURE, new Set())).toBe(FEATURE);
});

test("prunes removed items' bdds and evals from a project", () => {
  const root = mkdtempSync(join(tmpdir(), "gg-unit-prune-"));
  expect(pruneTests(root, new Set())).toEqual([]);
  mkdirSync(join(root, "tests", "bdd", "features"), { recursive: true });
  mkdirSync(join(root, "tests", "evals"), { recursive: true });
  writeFileSync(join(root, "tests", "bdd", "features", "demo.feature"), FEATURE);
  writeFileSync(join(root, "tests", "bdd", "features", "gone.feature"), "Feature: gone\n\n  @gone-gone-1.1\n  Scenario: x\n    Given y\n");
  writeFileSync(join(root, "tests", "bdd", "features", "kept.feature"), "Feature: kept\n\n  @kept-kept-1.1\n  Scenario: x\n    Given y\n");
  writeFileSync(join(root, "tests", "evals", "evals.json"), JSON.stringify({ evals: [{ id: 1, spec: "demo-demo-2.1", prompt: "p" }, { id: 2, spec: "demo-demo-2.2", prompt: "q" }] }));
  const changed = pruneTests(root, new Set(["demo-demo-2.1", "gone-gone-1.1"]));
  expect(changed).toEqual(["tests/bdd/features/demo.feature", "tests/bdd/features/gone.feature", "tests/evals/evals.json"]);
  expect(existsSync(join(root, "tests", "bdd", "features", "gone.feature"))).toBe(false);
  expect(JSON.parse(readFileSync(join(root, "tests", "evals", "evals.json"), "utf8")).evals).toHaveLength(1);
  expect(pruneTests(root, new Set(["demo-demo-2.1"]))).toEqual([]);
});
