import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "../../tests/unit/helpers";
import { installSkill, PROJECT_SKILL } from "./skill";

/** A skill of gg: its SKILL.md and one command, saying `version`. */
function skill(version: string): string {
  const dir = tempDir();
  mkdirSync(join(dir, "commands"));
  writeFileSync(join(dir, "SKILL.md"), `name: gg ${version}\n`);
  writeFileSync(join(dir, "commands/plan.md"), `plan ${version}\n`);
  return dir;
}

test("installSkill installs the running gg's skill into the project as a local agent skill", () => {
  const root = tempDir();
  expect(installSkill(skill("1"), root)).toBe(true);
  expect(readFileSync(join(root, PROJECT_SKILL, "SKILL.md"), "utf8")).toBe("name: gg 1\n");
  expect(readFileSync(join(root, PROJECT_SKILL, "commands/plan.md"), "utf8")).toBe("plan 1\n");
});

test("installSkill leaves the project's skill when it is the latest", () => {
  const root = tempDir();
  const source = skill("1");
  installSkill(source, root);
  expect(installSkill(source, root)).toBe(false);
});

test("installSkill replaces an older skill with the latest", () => {
  const root = tempDir();
  installSkill(skill("1"), root);
  writeFileSync(join(root, PROJECT_SKILL, "stale.md"), "stale\n");
  expect(installSkill(skill("1"), root)).toBe(true);
  expect(installSkill(skill("2"), root)).toBe(true);
  expect(readFileSync(join(root, PROJECT_SKILL, "commands/plan.md"), "utf8")).toBe("plan 2\n");
});

test("installSkill installs nothing without a skill to install", () => {
  const root = tempDir();
  expect(installSkill(tempDir(), root)).toBe(false);
  expect(installSkill(join(tempDir(), "none"), root)).toBe(false);
});

test("installSkill replaces a file where the skill goes", () => {
  const root = tempDir();
  mkdirSync(join(root, ".agents/skills"), { recursive: true });
  writeFileSync(join(root, PROJECT_SKILL), "not a skill\n");
  expect(installSkill(skill("1"), root)).toBe(true);
  expect(readFileSync(join(root, PROJECT_SKILL, "SKILL.md"), "utf8")).toBe("name: gg 1\n");
});
