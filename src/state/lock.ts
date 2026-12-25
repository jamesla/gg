// The lockfile `specs.lock`: a snapshot of the spec items that pass lint, so that lint,
// which is not deterministic, only has to look at the items that have drifted from it.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { isNumber, lines, numberOf } from "../lint/fixes";

/** The lockfile, in the project directory. */
export const FILE = "specs.lock";
/** The directory the specs are in, in the project directory. */
const SPECS = "specs";
/** What starts and ends a block of code in a spec. */
const FENCE = "```";

/** One spec item as the lockfile's schema describes it. */
export interface Item {
  /** `specFile`: path of the spec file, relative to the project root. */
  file: string;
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
 * number, with the lines up to the next item, such as a block of code that follows it.
 */
export function items(file: string, content: string): Item[] {
  const found: { number: string; body: string[] }[] = [];
  let fenced = false;
  for (const line of lines(content)) {
    const fence = line.trimStart().startsWith(FENCE);
    const number = fenced || fence ? undefined : numberOf(line);
    fenced = fenced !== fence;
    if (number !== undefined && isNumber(number)) {
      found.push({ number, body: [line] });
    } else {
      found[found.length - 1]?.body.push(line);
    }
  }
  return found.map(({ number, body }) => ({ file, number, hash: hash(body) }));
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

/**
 * The current state of the specs of the project directory `root`: every item of every
 * spec file, files in order of their path.
 */
export function snapshot(root: string): Item[] {
  const files = specFiles(root, SPECS).sort();
  return files.flatMap((file) => items(file, read(join(root, file)) ?? ""));
}

/** What a spec item is next to the lockfile, as `gg state show` names it. */
const UNCHANGED = "unchanged";
const MODIFIED = "modified";
const ADDED = "added";
/** The columns of the table `gg state show` shows. */
const COLUMNS = ["SPEC FILE", "NUMBER", "STATE"] as const;

/**
 * The items the lockfile of the project directory `root` holds. A lockfile that is
 * missing or cannot be read holds none.
 */
export function entries(root: string): Item[] {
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
    const { specFile: file, specNumber: number, specHash: hash } = spec ?? {};
    const held = typeof file === "string" && typeof number === "string" && typeof hash === "string";
    return held ? [{ file, number, hash }] : [];
  });
}

function same(a: Item, b: Item): boolean {
  return a.file === b.file && a.number === b.number;
}

function holds(held: Item[], item: Item): boolean {
  return held.some((entry) => same(entry, item) && entry.hash === item.hash);
}

/**
 * How many items of the specs of the project directory `root` the lockfile holds as they
 * are now: they passed lint before and have not changed since.
 */
export function locked(root: string): number {
  const held = entries(root);
  return snapshot(root).filter((item) => holds(held, item)).length;
}

/**
 * The items of the specs of the project directory `root` that have drifted from the
 * lockfile: added or modified since they passed lint.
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
  const specs = held.map((item) => ({ specFile: item.file, specHash: item.hash, specNumber: item.number }));
  try {
    writeFileSync(join(root, FILE), `${JSON.stringify({ specs }, null, 2)}\n`);
    return undefined;
  } catch (thrown) {
    return `failed to write ${FILE}: ${reason(thrown)}`;
  }
}

/**
 * `gg state add`: adds the item `number` of the spec file `file`, as it is in the specs
 * of the project directory `root` now, to the lockfile, in place of what the lockfile
 * held for it. Returns why it failed: the specs have no such item.
 */
export function add(root: string, file: string, number: string): string | undefined {
  const is = (item: Item) => item.file === file && item.number === number;
  const current = snapshot(root).filter(is);
  if (current.length === 0) {
    return `${file} ${number} is not in the specs`;
  }
  const kept = entries(root).filter((item) => !is(item));
  return save(root, [...kept, ...current].sort(order));
}

/**
 * `gg state rm`: removes the item `number` of the spec file `file` from the lockfile of
 * the project directory `root`. Returns why it failed: the lockfile does not hold it.
 */
export function rm(root: string, file: string, number: string): string | undefined {
  const held = entries(root);
  const kept = held.filter((item) => item.file !== file || item.number !== number);
  if (kept.length === held.length) {
    return `${file} ${number} is not in ${FILE}`;
  }
  return save(root, kept);
}

/**
 * `gg state show`: the lockfile of the project directory `root` next to its specs, as a
 * table with a row per spec item: `unchanged` when the lockfile holds the item as it is
 * now, `modified` when it holds it as it was and `added` when it does not hold it. Only
 * the added and modified items have a row, unless `all`: the unchanged ones then come
 * after them, a blank line apart. A summary counting each state ends the table.
 */
export function show(root: string, all: boolean): string {
  const held = entries(root);
  const state = (item: Item) => {
    if (!held.some((entry) => same(entry, item))) {
      return ADDED;
    }
    return holds(held, item) ? UNCHANGED : MODIFIED;
  };
  const rows = snapshot(root)
    .sort(order)
    .map((item) => ({ item, state: state(item) }));
  const width = (column: 0 | 1, cell: (item: Item) => string) =>
    Math.max(COLUMNS[column].length, ...rows.map((row) => cell(row.item).length));
  const [files, numbers] = [width(0, (item) => item.file), width(1, (item) => item.number)];
  const row = (file: string, number: string, state: string) =>
    `${file.padEnd(files)}  ${number.padEnd(numbers)}  ${state}\n`;
  const count = (of: string) => rows.filter((row) => row.state === of).length;
  const group = (unchanged: boolean) =>
    rows
      .filter((row) => (row.state === UNCHANGED) === unchanged)
      .map((found) => row(found.item.file, found.item.number, found.state))
      .join("");
  const groups = [row(...COLUMNS) + group(false), all ? group(true) : ""];
  const summary = `${count(MODIFIED)} ${MODIFIED}, ${count(ADDED)} ${ADDED}, ${count(UNCHANGED)} ${UNCHANGED}\n`;
  return [...groups.filter((group) => group !== ""), summary].join("\n");
}
