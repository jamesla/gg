// The lockfile `./specs.lock`, and the state of each spec item against it.
// spec: cli-state-state-1.1, cli-state-state-1.2, cli-state-state-1.3, cli-state-state-1.5, cli-state-ls-ls-1.1
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { allItems, hashOf, type SpecItem } from "../specs/specs.ts";

export const LOCKFILE = "specs.lock";

export interface Entry {
  specFile: string;
  specHash: string;
  specNumber: string;
  specPath: string;
  appliedHash?: string;
}

export type State = "added" | "modified" | "planned" | "applied" | "removed";

export interface Row {
  state: State;
  file: string;
  number: string;
  path: string;
  /** The item's text, or `-` for a removed item. */
  text: string;
  item?: SpecItem;
  entry?: Entry;
}

export function readLock(root: string): Entry[] {
  const file = join(root, LOCKFILE);
  if (!existsSync(file)) return [];
  const parsed = JSON.parse(readFileSync(file, "utf8")) as { specs?: Entry[] };
  return parsed.specs ?? [];
}

/** Writes the lockfile with each entry's keys in the schema's order. */
export function writeLock(root: string, entries: Entry[]): void {
  const specs = entries.map((e) => {
    const entry: Entry = { specFile: e.specFile, specHash: e.specHash, specNumber: e.specNumber, specPath: e.specPath };
    if (e.appliedHash !== undefined) entry.appliedHash = e.appliedHash;
    return entry;
  });
  writeFileSync(join(root, LOCKFILE), `${JSON.stringify({ specs }, null, 2)}\n`);
}

export function sameItem(entry: Entry, item: { file: string; number: string; path: string }): boolean {
  return entry.specFile === item.file && entry.specNumber === item.number && entry.specPath === item.path;
}

/** The state of one item against its lockfile entry, if it has one. */
export function stateOf(item: SpecItem, entry: Entry | undefined): State {
  if (!entry) return "added";
  const hash = hashOf(item.raw);
  if (entry.specHash !== hash) return "modified";
  return entry.appliedHash === hash ? "applied" : "planned";
}

/** Every item of the specs and every entry of the lockfile, each in one state. */
export function rowsOf(items: SpecItem[], entries: Entry[]): Row[] {
  const rows: Row[] = items.map((item) => {
    const entry = entries.find((e) => sameItem(e, item));
    return { state: stateOf(item, entry), file: item.file, number: item.number, path: item.path, text: item.text, item, entry };
  });
  for (const entry of entries) {
    if (items.some((item) => sameItem(entry, item))) continue;
    rows.push({ state: "removed", file: entry.specFile, number: entry.specNumber, path: entry.specPath, text: "-", entry });
  }
  return rows;
}

export function projectRows(root: string): Row[] {
  return rowsOf(allItems(root), readLock(root));
}
