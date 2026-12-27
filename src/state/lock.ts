// The lockfile `specs.lock`: a snapshot of the spec items that pass plan, so that plan,
// which is not deterministic, only has to look at the items that have drifted from it.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { outline, samePath } from "../plan/fixes";

/** The lockfile, in the project directory. */
export const FILE = "specs.lock";
/** The directory the specs are in, in the project directory. */
const SPECS = "specs";

/**
 * One spec item as the lockfile's schema describes it. An item is identified by its file,
 * its path and its number.
 */
export interface Item {
  /** `specFile`: path of the spec file, relative to the project root. */
  file: string;
  /**
   * `specPath`: the headings and parent items the item sits under, e.g.
   * `plan > 1. requirements > 1.9`. A lockfile written before items had a path holds none
   * for them: such an entry stands for the items of its file and number, whatever their path.
   */
  path?: string;
  /** `specNumber`: number of the item within the file. */
  number: string;
  /** `specHash`: sha256 of the item's text, in hex. */
  hash: string;
}

/** The message of whatever was thrown. */
export function reason(thrown: unknown): string {
  return thrown instanceof Error ? thrown.message : String(thrown);
}

/** The content of a file, or nothing when it cannot be read. */
export function read(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

/** The hash of an item's text: its lines, without the blank ones that end it. */
export function hash(body: string[]): string {
  return createHash("sha256").update(body.join("\n").trimEnd()).digest("hex");
}

/**
 * The items in the content of the spec file `file`. An item is a line starting with a
 * number, with the lines up to the next item, such as a block of code that follows it,
 * and the headings and parent items it sits under.
 */
export function items(file: string, content: string): Item[] {
  return outline(content).map(({ number, path, body }) => ({ file, path, number, hash: hash(body) }));
}

/** The spec files in the directory `dir` of the project directory `root`. */
function specFiles(root: string, dir: string): string[] {
  let entries;
  try {
    entries = readdirSync(join(root, dir), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      return specFiles(root, path);
    }
    return path.endsWith(".md") ? [path] : [];
  });
}

/** The spec files of the project directory `root`: its markdown files under specs, in order of their path. */
export function specs(root: string): string[] {
  return specFiles(root, SPECS).sort();
}

/**
 * The current state of the specs of the project directory `root`: every item of every
 * spec file, files in order of their path.
 */
export function snapshot(root: string): Item[] {
  return specs(root).flatMap((file) => items(file, read(join(root, file)) ?? ""));
}

/** What a spec item is next to the lockfile, as `gg state ls` names it. */
const UNCHANGED = "unchanged";
const MODIFIED = "modified";
const ADDED = "added";

/**
 * The items the lockfile of the project directory `root` holds, as it holds them. A
 * lockfile that is missing or cannot be read holds none.
 */
function held(root: string): Item[] {
  let specs: unknown;
  try {
    specs = JSON.parse(read(join(root, FILE)) ?? "")?.specs;
  } catch {
    return [];
  }
  if (!Array.isArray(specs)) {
    return [];
  }
  return specs.flatMap((spec: Record<string, unknown> | null) => {
    const { specFile: file, specPath: path, specNumber: number, specHash: hash } = spec ?? {};
    const valid = typeof file === "string" && typeof number === "string" && typeof hash === "string";
    if (!valid || (path !== undefined && typeof path !== "string")) {
      return [];
    }
    return [typeof path === "string" ? { file, path, number, hash } : { file, number, hash }];
  });
}

/**
 * The items the lockfile of the project directory `root` holds, each with its path: an
 * entry the lockfile holds without one stands for each item of the specs of its file and
 * number, and keeps no path only when the specs have no such item.
 */
export function entries(root: string): Item[] {
  const current = snapshot(root);
  const found = held(root).flatMap((entry) => {
    if (entry.path !== undefined) {
      return [entry];
    }
    const now = current.filter((item) => item.file === entry.file && item.number === entry.number);
    return now.length === 0 ? [entry] : now.map((item) => ({ ...entry, path: item.path }));
  });
  return found.filter((entry, at) => found.findIndex((other) => same(other, entry) && other.hash === entry.hash) === at);
}

/** True when two items are the same item: of the same file, path and number. */
export function same(a: Item, b: Item): boolean {
  return a.file === b.file && a.number === b.number && (a.path ?? "") === (b.path ?? "") && (a.path === undefined) === (b.path === undefined);
}

function holds(held: Item[], item: Item): boolean {
  return held.some((entry) => same(entry, item) && entry.hash === item.hash);
}

/**
 * How many items of the specs of the project directory `root` the lockfile holds as they
 * are now: they passed plan before and have not changed since.
 */
export function locked(root: string): number {
  const held = entries(root);
  return snapshot(root).filter((item) => holds(held, item)).length;
}

/**
 * The items of the specs of the project directory `root` that have drifted from the
 * lockfile: added or modified since they passed plan.
 */
export function drift(root: string): Item[] {
  const held = entries(root);
  return snapshot(root).filter((item) => !holds(held, item));
}

/** Where an item goes in the lockfile: by file, then by number, part by part. */
export function order(a: Item, b: Item): number {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  const parts = (item: Item) => item.number.split(".").map((part) => (/^[0-9]+$/.test(part) ? Number(part) : Infinity));
  const [left, right] = [parts(a), parts(b)];
  const differs = left.findIndex((part, n) => part !== right[n]);
  if (differs < 0) {
    return left.length - right.length;
  }
  const other = right[differs];
  return other === undefined || (left[differs] as number) > other ? 1 : -1;
}

/** Writes the lockfile of the project directory `root`, holding `held`. Returns why it could not. */
export function save(root: string, held: Item[]): string | undefined {
  const specs = held.map((item) => ({
    specFile: item.file,
    specHash: item.hash,
    specNumber: item.number,
    ...(item.path === undefined ? {} : { specPath: item.path }),
  }));
  try {
    writeFileSync(join(root, FILE), `${JSON.stringify({ specs }, null, 2)}\n`);
    return undefined;
  } catch (thrown) {
    return `failed to write ${FILE}: ${reason(thrown)}`;
  }
}

/** An item as `gg state` names it: its file and number, then its path when it is given. */
function named(file: string, number: string, path: string | undefined): string {
  return path === undefined ? `${file} ${number}` : `${file} ${number} (${path})`;
}

/**
 * The one item of `found`, of the file `file` and the number `number`, that `path` names:
 * any path when it is not given. Returns why there is not one: there is none, or there are
 * items of that number under different paths and `path` does not say which.
 */
function identify(found: Item[], file: string, number: string, path: string | undefined, missing: string): Item[] | string {
  const matching = found.filter((item) => item.file === file && item.number === number && (path === undefined || samePath(item.path ?? "", path)));
  if (matching.length === 0) {
    return `${named(file, number, path)} is not in ${missing}`;
  }
  const paths = [...new Set(matching.map((item) => item.path ?? ""))];
  if (paths.length > 1) {
    return `${file} ${number} is ambiguous: give its path with --path, one of: ${paths.map((each) => JSON.stringify(each)).join(", ")}`;
  }
  const first = matching[0] as Item;
  return matching.filter((item) => same(item, first));
}

/**
 * `gg state add`: adds the item `number` of the spec file `file`, under `path` when it is
 * given, as it is in the specs of the project directory `root` now, to the lockfile, in
 * place of what the lockfile held for it. Only that item changes. Returns why it failed:
 * the specs have no such item, or `path` is needed to say which item it is.
 */
export function add(root: string, file: string, number: string, path?: string): string | undefined {
  const current = identify(snapshot(root), file, number, path, "the specs");
  if (typeof current === "string") {
    return current;
  }
  const item = current[0] as Item;
  const kept = entries(root).filter((entry) => !same(entry, item));
  return save(root, [...kept, ...current].sort(order));
}

/**
 * `gg state rm`: removes the item `number` of the spec file `file`, under `path` when it is
 * given, from the lockfile of the project directory `root`. Only that item changes. Returns
 * why it failed: the lockfile does not hold it, or `path` is needed to say which item it is.
 */
export function rm(root: string, file: string, number: string, path?: string): string | undefined {
  const held = entries(root);
  const found = identify(held, file, number, path, FILE);
  if (typeof found === "string") {
    return found;
  }
  const item = found[0] as Item;
  return save(root, held.filter((entry) => !same(entry, item)));
}

/**
 * `gg state ls`: each spec item of the project directory `root` next to the lockfile, as
 * `<spec file>:<number>` and its state: `unchanged` when the lockfile holds the item as it
 * is now, `modified` when it holds it as it was and `added` when it does not hold it. Only
 * the added and modified items are listed, unless `all`: the unchanged ones then come
 * after them, a blank line apart. A summary counting each state ends the list.
 */
export function ls(root: string, all: boolean): string {
  const held = entries(root);
  const state = (item: Item) => {
    if (!held.some((entry) => same(entry, item))) {
      return ADDED;
    }
    return holds(held, item) ? UNCHANGED : MODIFIED;
  };
  const rows = snapshot(root)
    .sort(order)
    .map((item) => ({ name: `${item.file}:${item.number}`, state: state(item) }));
  const listed = rows.filter((row) => all || row.state !== UNCHANGED);
  const width = Math.max(0, ...listed.map((row) => row.name.length));
  const group = (unchanged: boolean) =>
    listed
      .filter((row) => (row.state === UNCHANGED) === unchanged)
      .map((row) => `${row.name.padEnd(width)}  ${row.state}\n`)
      .join("");
  const count = (of: string) => rows.filter((row) => row.state === of).length;
  const summary = `${count(MODIFIED)} ${MODIFIED}, ${count(ADDED)} ${ADDED}, ${count(UNCHANGED)} ${UNCHANGED}\n`;
  return `\n${[group(false), group(true), summary].filter((part) => part !== "").join("\n")}`;
}
