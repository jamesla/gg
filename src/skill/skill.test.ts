import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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

// spec: specs-1.10
test("installSkill installs a read-only skill, as the nix store holds it, writable, so it can be replaced and deleted", () => {
  const root = tempDir();
  const source = skill("1");
  chmodSync(join(source, "commands/plan.md"), 0o444);
  chmodSync(join(source, "commands"), 0o555);
  chmodSync(join(source, "SKILL.md"), 0o444);
  expect(installSkill(source, root)).toBe(true);
  expect(statSync(join(root, PROJECT_SKILL, "commands/plan.md")).mode & 0o777).toBe(0o644);
  expect(statSync(join(root, PROJECT_SKILL, "commands")).mode & 0o777).toBe(0o755);
  // A skill a gg left read-only before is replaced all the same.
  chmodSync(join(root, PROJECT_SKILL, "commands/plan.md"), 0o444);
  chmodSync(join(root, PROJECT_SKILL, "commands"), 0o555);
  expect(installSkill(skill("2"), root)).toBe(true);
  expect(readFileSync(join(root, PROJECT_SKILL, "commands/plan.md"), "utf8")).toBe("plan 2\n");
  rmSync(join(root, PROJECT_SKILL), { recursive: true });
  chmodSync(join(source, "commands"), 0o755);
});
