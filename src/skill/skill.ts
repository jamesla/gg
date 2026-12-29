// gg's agent skill in the project: the skill of the gg that runs, generated from its
// commands, kept in the repo as a local agent skill under `.agents/skills/gg`, so the
// project's agents always have the latest one.

import { chmodSync, cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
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

/**
 * Makes the directory `dir` and what it holds the user's to change, as a project's files are:
 * a skill copied from gg's package, such as one in the nix store, is read-only, and a skill
 * that is read-only can be neither replaced nor deleted.
 */
function writable(dir: string): void {
  chmodSync(dir, 0o755);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      writable(path);
    } else {
      chmodSync(path, 0o644);
    }
  }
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
 * is nothing to install. The installed skill is left writable, so a later gg can replace it.
 * Says whether it changed the project's skill. spec: specs-1.10
 */
export function installSkill(source: string, root: string): boolean {
  if (!existsSync(join(source, "SKILL.md"))) {
    return false;
  }
  const target = join(root, PROJECT_SKILL);
  if (existsSync(target) && statSync(target).isDirectory() && same(source, target)) {
    return false;
  }
  if (existsSync(target) && statSync(target).isDirectory()) {
    writable(target);
  }
  rmSync(target, { recursive: true, force: true });
  cpSync(source, target, { recursive: true, dereference: true });
  writable(target);
  return true;
}
