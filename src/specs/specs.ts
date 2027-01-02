// Reads numbered spec items out of spec files, and checks a spec file's format and numbering.
// spec: cli-plan-plan-1.1, cli-plan-plan-1.1.1, cli-plan-plan-1.1.2, cli-state-state-1.3, cli-state-add-add-1.1.4
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

export interface SpecItem {
  /** The spec file, relative to the project root, e.g. `specs/cli/plan/plan.md`. */
  file: string;
  /** The item's number, e.g. `1.2.1`, or `1` for a section heading. */
  number: string;
  /** The item's text, without its number. */
  text: string;
  /** The headings and parent items the item sits under, joined with ` > `. */
  path: string;
  /** The item's line as written, which its hash is taken of. */
  raw: string;
  /** The item's 1-based line number in its file. */
  line: number;
  /** True for a `## N. heading` section. */
  heading: boolean;
  /** The section heading the item sits under, e.g. `evals`. */
  section: string;
  /** The number of the item it sits under: the section's number for a top-level item. */
  parent: string;
}

const HEADING = /^##\s+(\d+)\.\s+(.*)$/;
const ITEM = /^(\s*)[-*]\s+(\d+(?:\.\d+)+)\s+(.*)$/;
const BULLET = /^\s*[-*]\s+/;

/** The sha256 of an item's line as written: changing its text changes its hash. */
export function hashOf(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/** The id a spec file's items are named by, e.g. `cli-plan-plan` for `specs/cli/plan/plan.md`. */
export function specIdOf(file: string): string {
  return file
    .replace(/^specs\//, "")
    .replace(/\.md$/, "")
    .split("/")
    .join("-");
}

/** The id of an item, as bdds tag it, e.g. `cli-plan-plan-1.4`. */
export function itemIdOf(item: { file: string; number: string }): string {
  return `${specIdOf(item.file)}-${item.number}`;
}

export function titleOf(content: string): string {
  const title = content.split("\n").find((line) => line.startsWith("# "));
  return title === undefined ? "" : title.slice(2).trim();
}

/** Every numbered item of a spec file, section headings included, in file order. */
export function parseSpec(file: string, content: string): SpecItem[] {
  const lines = content.split("\n");
  const title = titleOf(content);
  const items: SpecItem[] = [];
  let heading = "";
  let section = "";
  let sectionNumber = "";
  const parents: { indent: number; number: string }[] = [];
  lines.forEach((raw, index) => {
    const h = HEADING.exec(raw);
    if (h) {
      const text = h[2]!.trim();
      heading = `${h[1]}. ${text}`;
      section = text;
      sectionNumber = h[1]!;
      parents.length = 0;
      items.push({ file, number: h[1]!, text, path: title, raw, line: index + 1, heading: true, section, parent: "" });
      return;
    }
    const i = ITEM.exec(raw);
    if (!i || heading === "") return;
    const indent = i[1]!.length;
    while (parents.length > 0 && parents[parents.length - 1]!.indent >= indent) parents.pop();
    const path = [title, heading, ...parents.map((p) => p.number)].join(" > ");
    const parent = parents.length > 0 ? parents[parents.length - 1]!.number : sectionNumber;
    items.push({ file, number: i[2]!, text: i[3]!.trim(), path, raw, line: index + 1, heading: false, section, parent });
    parents.push({ indent, number: i[2]! });
  });
  return items;
}

/** Why a spec file does not match the feature format, if it does not. */
export function formatErrors(content: string): string[] {
  const errors: string[] = [];
  const lines = content.split("\n");
  const first = lines.find((line) => line.trim() !== "");
  if (first === undefined || !first.startsWith("# ")) errors.push("does not start with a `# <name>` title");
  let headings = 0;
  lines.forEach((line, index) => {
    if (line.startsWith("## ")) {
      if (HEADING.test(line)) headings++;
      else errors.push(`line ${index + 1}: heading is not numbered as \`## <n>. <name>\``);
      return;
    }
    if (!BULLET.test(line)) return;
    if (headings === 0) errors.push(`line ${index + 1}: item sits under no numbered heading`);
    else if (!ITEM.test(line)) errors.push(`line ${index + 1}: item is not numbered`);
  });
  if (headings === 0) errors.push("has no numbered `## <n>. <name>` heading");
  return errors;
}

export interface Misnumbered {
  item: SpecItem;
  expected: string;
}

/** The items whose number is not the next one under their heading or parent item. */
export function numberingErrors(items: SpecItem[]): Misnumbered[] {
  const errors: Misnumbered[] = [];
  const counts = new Map<string, number>();
  let headings = 0;
  for (const item of items) {
    if (item.heading) {
      headings++;
      if (item.number !== String(headings)) errors.push({ item, expected: String(headings) });
      continue;
    }
    const key = `${item.path}`;
    const next = (counts.get(key) ?? 0) + 1;
    counts.set(key, next);
    const expected = `${item.parent}.${next}`;
    if (item.number !== expected) errors.push({ item, expected });
  }
  return errors;
}

/** Every spec file under `<root>/specs`, relative to the root, sorted. */
export function specFiles(root: string): string[] {
  const dir = join(root, "specs");
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  const walk = (current: string): void => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith(".md")) files.push(relative(root, full).split(sep).join("/"));
    }
  };
  walk(dir);
  return files.sort();
}

/** Every item of every spec file of the project. */
export function allItems(root: string): SpecItem[] {
  return specFiles(root).flatMap((file) => parseSpec(file, readFileSync(join(root, file), "utf8")));
}
