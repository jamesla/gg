import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "../../tests/unit/helpers";
import { instructions } from "../agent/agent";
import { BDD_SKILL, bddPrompt, featureOf, FEATURES, uncovered } from "./bdd";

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
