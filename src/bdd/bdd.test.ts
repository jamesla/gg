import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "../../tests/unit/helpers";
import { instructions } from "../agent/agent";
import { BDD_SKILL, bddPrompt, type Drifted, featureOf, FEATURES, stale, tagOf, uncovered } from "./bdd";

test("the bdd skill gg carries is the project's, as it is", () => {
  expect(BDD_SKILL).toBe(readFileSync(join(import.meta.dir, "skill/SKILL.md"), "utf8"));
});

test("the bdd of a spec mirrors the spec's path under the features", () => {
  expect(featureOf("specs/a.md")).toBe(`${FEATURES}/a.feature`);
  expect(featureOf("specs/state/ls/ls.md")).toBe("tests/bdd/features/state/ls/ls.feature");
});

test("a spec is covered when its bdd exists", () => {
  const root = tempDir();
  expect(uncovered(root)).toEqual([]);
  mkdirSync(join(root, "specs/b"), { recursive: true });
  writeFileSync(join(root, "specs/a.md"), "- 1.1 a\n");
  writeFileSync(join(root, "specs/b/b.md"), "- 1.1 b\n");
  writeFileSync(join(root, "specs/b/b.tpl"), "b\n");
  expect(uncovered(root)).toEqual(["specs/a.md", "specs/b/b.md"]);
  mkdirSync(join(root, FEATURES, "b"), { recursive: true });
  writeFileSync(join(root, FEATURES, "b/b.feature"), "Feature: b\n");
  expect(uncovered(root)).toEqual(["specs/a.md"]);
});

test("the agent is asked to follow the bdd skill for each spec to cover", () => {
  expect(bddPrompt(["specs/a.md", "specs/b/b.md"])).toBe(
    `${instructions(BDD_SKILL)}\n\n## Specs to cover\n\n- specs/a.md -> tests/bdd/features/a.feature\n- specs/b/b.md -> tests/bdd/features/b/b.feature`,
  );
});

test("an item's tag is its spec's path under specs, joined with -, then its number", () => {
  expect(tagOf("specs/state/ls/ls.md", "1.2")).toBe("@state-ls-ls-1.2");
});

// spec: cli-plan-plan-1.22
test("the scenarios to update are those of modified items, and of added items no scenario is tagged with, in bdds that exist", () => {
  const root = tempDir();
  mkdirSync(join(root, FEATURES), { recursive: true });
  writeFileSync(join(root, FEATURES, "a.feature"), "Feature: a\n\n  @a-1.1\n  Scenario: one\n");
  const items: Drifted[] = [
    { file: "specs/a.md", number: "1.1", state: "added" },
    { file: "specs/a.md", number: "1.10", state: "added" },
    { file: "specs/a.md", number: "1.1", state: "modified" },
    { file: "specs/a.md", number: "1.2", state: "modified" },
    { file: "specs/a.md", number: "1.2", state: "modified" },
    { file: "specs/b.md", number: "1.1", state: "modified" },
  ];
  expect(stale(root, items)).toEqual([
    { file: "specs/a.md", number: "1.10", state: "added" },
    { file: "specs/a.md", number: "1.2", state: "modified" },
  ]);
});

test("the agent is asked to update the scenarios of each item listed, in the bdd of its spec", () => {
  const updates: Drifted[] = [{ file: "specs/a.md", number: "1.2", state: "modified" }];
  expect(bddPrompt([], updates)).toBe(`${instructions(BDD_SKILL)}\n\n## Scenarios to update\n\n- specs/a.md 1.2 (modified) -> tests/bdd/features/a.feature @a-1.2`);
  expect(bddPrompt(["specs/b.md"], updates)).toContain("## Specs to cover\n\n- specs/b.md -> tests/bdd/features/b.feature\n\n## Scenarios to update");
});
