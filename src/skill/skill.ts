// gg's agent skill in the project: the skill of the gg that runs, generated from its
// commands, kept in the repo as a local agent skill under `.agents/skills/gg`, so the
// project's agents always have the latest one.

import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

/** Where a project keeps gg's skill, relative to its root. */
export const PROJECT_SKILL = ".agents/skills/gg";

/** The files under `dir`, relative to it, sorted. */
function files(dir: string, under = ""): string[] {
  return readdirSync(join(dir, under), { withFileTypes: true })
    .flatMap((entry) => {
      const path = under === "" ? entry.name : `${under}/${entry.name}`;
      return entry.isDirectory() ? files(dir, path) : [path];
    })
    .sort();
}

/** Whether the directories `a` and `b` hold the same files with the same contents. */
function same(a: string, b: string): boolean {
  const names = files(a);
  return (
    names.join("\n") === files(b).join("\n") &&
    names.every((name) => readFileSync(join(a, name)).equals(readFileSync(join(b, name))))
  );
}

/**
 * Installs the skill in `source`, the running gg's, into the project `root` as a local agent
 * skill, replacing the one there when it is not the same. Without a skill in `source` there
 * is nothing to install. Says whether it changed the project's skill.
 */
export function installSkill(source: string, root: string): boolean {
  if (!existsSync(join(source, "SKILL.md"))) {
    return false;
  }
  const target = join(root, PROJECT_SKILL);
  if (existsSync(target) && statSync(target).isDirectory() && same(source, target)) {
    return false;
  }
  rmSync(target, { recursive: true, force: true });
  cpSync(source, target, { recursive: true, dereference: true });
  return true;
}
