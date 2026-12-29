// The references from src to the spec items it implements: a comment naming each item by
// the id its bdd tags it with, e.g. `spec: cli-plan-plan-1.21`, or several, comma separated.
// `gg apply` reads them to remove the code of removed items, and fails when src references
// an item that is neither in the specs nor removed in the lockfile.
// spec: cli-apply-apply-1.10.13, cli-apply-apply-1.15, cli-apply-apply-1.16

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { Item } from "../state/lock";

/** Where the code that references spec items lives, in the project directory. */
export const SRC = "src";

/** Folders of src that hold no code of the project: what packages and builds leave. */
const SKIPPED = new Set(["node_modules", "result", "coverage", ".git"]);

/** One id of a spec item, as a reference names it. */
const ID = String.raw`[A-Za-z0-9_][\w-]*?-\d+(?:\.\d+)*`;
/** A reference: `spec:`, then one id or more, comma separated. */
const REFERENCE = new RegExp(String.raw`\bspec:\s*(${ID}(?:\s*,\s*${ID})*)`, "g");

/** The name of a spec file, as ids start with it: its path under `specs/`, without `.md`, joined with `-`. */
export function specName(file: string): string {
  return file.replace(/^(\.\/)?specs\//, "").replace(/\.md$/, "").split("/").join("-");
}

/** The id of a spec item, as its bdd tags it, e.g. `cli-plan-plan-1.21`. */
export function idOf(item: { file: string; number: string }): string {
  return `${specName(item.file)}-${item.number}`;
}

/** The ids the references in `text` name. */
export function referenced(text: string): string[] {
  return [...text.matchAll(REFERENCE)].flatMap((found) => (found[1] ?? "").split(",").map((id) => id.trim()));
}

/** The files under `under` of the project directory `root`, relative to it. */
function files(root: string, under: string): string[] {
  let entries;
  try {
    entries = readdirSync(join(root, under), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = `${under}/${entry.name}`;
    if (entry.isDirectory()) {
      return SKIPPED.has(entry.name) ? [] : files(root, path);
    }
    return entry.isFile() ? [path] : [];
  });
}

/** The references of the src of the project directory `root`: each id, with the files that name it. */
export function references(root: string): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of files(root, SRC).sort()) {
    let text: string;
    try {
      text = readFileSync(join(root, file), "utf8");
    } catch {
      continue;
    }
    for (const id of new Set(referenced(text))) {
      found.set(id, [...(found.get(id) ?? []), file]);
    }
  }
  return found;
}

/** A reference that should not be there: its id and the files naming it. */
export interface Stray {
  id: string;
  files: string[];
}

/**
 * The references of the src of `root` to items that are neither in `current`, the items of
 * the specs, nor in `removed`, the items removed from the specs the lockfile still holds.
 */
export function dangling(root: string, current: Item[], removed: Item[]): Stray[] {
  const known = new Set([...current, ...removed].map(idOf));
  return [...references(root)].filter(([id]) => !known.has(id)).map(([id, files]) => ({ id, files }));
}

/** The references of the src of `root` to `removed` items that no item of the specs, `current`, shares the id of. */
export function leftover(root: string, current: Item[], removed: Item[]): Stray[] {
  const kept = new Set(current.map(idOf));
  const gone = new Set(removed.map(idOf).filter((id) => !kept.has(id)));
  return [...references(root)].filter(([id]) => gone.has(id)).map(([id, files]) => ({ id, files }));
}

/** Strays as gg names them: each id, then the files naming it. */
export function describe(strays: Stray[]): string {
  return strays.map((stray) => `${stray.id} (${stray.files.join(", ")})`).join(", ");
}
