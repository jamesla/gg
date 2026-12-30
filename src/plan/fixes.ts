// The fixes the plan skill suggests: reading them from its json output, showing
// one and applying one to its file.

/** What plan shows before the fixes it suggests. */
export const INTRO = `gg will suggest the following fixes.
Fix actions are indicated with the following symbols:
  ~ replace
  - delete
`;
/** What plan shows, without --fix, before the items it flags. */
export const FOUND = "gg found the following specs failing plan:\n";
/** What plan shows when it suggests no fix. */
export const PASS = "No fixes suggested. Specs pass plan.\n";
/** What plan asks after each fix it shows. */
export const PROMPT = "Accept? (y/n/a) ";
/** Shown as the offending line when the item is not in its file. */
const MISSING = "(not found)";

/**
 * The summary plan ends with: the fixes it changed the specs with, the fixes the user
 * rejected and the items that had passed before, which plan ignored.
 */
export function summary(changed: number, rejected: number, ignored: number): string {
  return `Lint: ${changed} changed, ${rejected} rejected, ${ignored} previously passing (ignored).\n`;
}

/** What plan shows, with --fix, when it ends with items left drifted, such as those whose fix was rejected. */
export const FAILED = "Plan failed. Edit the rejected specs, then run gg plan again:\n";

/** The end of plan's output when items are left drifted: that plan failed, then each item, by its file and number. */
export function failed(left: { file: string; number: string }[]): string {
  return `${FAILED}${left.map((item) => `  - ${item.file} ${item.number}\n`).join("")}`;
}

/** One fix suggested by plan, as its output schema describes it. */
export interface Fix {
  /** `specFile`: path of the spec file, relative to the project root. */
  file: string;
  /** `specNumber`: number of the offending item within the file. */
  number: string;
  /**
   * `suggestedFix`: the line to replace the item with, or several lines, one per item, to
   * replace it with several items. Empty to delete the item. spec: cli-plan-plan-1.23
   */
  suggested: string;
  /**
   * `specPath`: the headings and parent items the offending item sits under, e.g.
   * `plan > 1. requirements > 1.9`. Without it, the item is the only one of its number.
   */
  path?: string;
}

/** The lines of a text, without what ends them. */
export function lines(text: string): string[] {
  const found = text.split("\n");
  if (found[found.length - 1] === "") {
    found.pop();
  }
  return found.map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads one item of plan's output. */
function fix(item: unknown): Fix | undefined {
  if (!isObject(item)) {
    return undefined;
  }
  const { specFile: file, specNumber: number, suggestedFix: suggested, specPath: path } = item;
  if (typeof file !== "string" || typeof number !== "string" || number === "" || typeof suggested !== "string") {
    return undefined;
  }
  if (path !== undefined && typeof path !== "string") {
    return undefined;
  }
  return path === undefined ? { file, number, suggested } : { file, number, suggested, path };
}

/** Reads plan's json output: an array of fixes. Throws an error saying why it is not one. */
export function parse(text: string): Fix[] {
  const output: unknown = JSON.parse(text.trim());
  if (!Array.isArray(output)) {
    throw new Error("not an array");
  }
  return output.map((item, n) => {
    const read = fix(item);
    if (!read) {
      throw new Error(`item ${n} is not a fix`);
    }
    return read;
  });
}

/** The properties of a fix in plan's output that are required. */
const PROPERTIES = ["specFile", "specNumber", "suggestedFix"];
/** The property of a fix in plan's output that may be left out. There are no others. */
const OPTIONAL = ["specPath"];
/** The patterns the schema of plan's output gives a spec file and an item's number. */
const FILE_PATTERN = /^specs\/.+\.md$/;
const NUMBER_PATTERN = /^[0-9]+(\.[0-9]+)*$/;
const PATTERNS: Record<string, RegExp> = { specFile: FILE_PATTERN, specNumber: NUMBER_PATTERN };

/** True for the number of a spec item, e.g. `1.2.1`. */
export function isNumber(word: string): boolean {
  return NUMBER_PATTERN.test(word);
}

/**
 * Why `output` does not match the schema of plan's output: an array of fixes, each an
 * object with the properties in `PROPERTIES` and maybe those in `OPTIONAL`, all strings,
 * and no others. Empty when it
 * matches.
 */
export function schemaErrors(output: unknown): string[] {
  if (!Array.isArray(output)) {
    return ["output must be of type array"];
  }
  const errors: string[] = [];
  output.forEach((item: unknown, n) => {
    if (!isObject(item)) {
      errors.push(`output[${n}] must be of type object`);
      return;
    }
    for (const key of PROPERTIES) {
      const value = item[key];
      const pattern = PATTERNS[key];
      if (!(key in item)) {
        errors.push(`output[${n}] is missing ${key}`);
      } else if (typeof value !== "string") {
        errors.push(`output[${n}].${key} must be of type string`);
      } else if (pattern && !pattern.test(value)) {
        errors.push(`output[${n}].${key} must match ${pattern.source.replaceAll("\\/", "/")}`);
      }
    }
    for (const key of OPTIONAL.filter((key) => key in item && typeof item[key] !== "string")) {
      errors.push(`output[${n}].${key} must be of type string`);
    }
    for (const key of Object.keys(item).filter((key) => !PROPERTIES.includes(key) && !OPTIONAL.includes(key))) {
      errors.push(`output[${n}] must not have the property ${key}`);
    }
  });
  return errors;
}

/**
 * The number a spec line starts with, after its list or heading markers: `1.2` for
 * `- 1.2 one thing` and `1` for `## 1. usage`.
 */
export function numberOf(line: string): string | undefined {
  const word = line.replace(/^[\s\-*#]+/, "").split(/\s+/)[0];
  return word ? word.replace(/\.+$/, "") : undefined;
}

/** True when the fix's file stays inside the project root. */
export function isSafe(fix: Fix): boolean {
  const parts = fix.file.split("/").filter((part) => part !== "");
  return parts.length > 0 && !fix.file.startsWith("/") && parts.every((part) => part !== ".." && part !== ".");
}

/** What separates the headings and parent items of an item's path. */
export const PATH_SEPARATOR = " > ";
/** What starts and ends a block of code in a spec. */
const FENCE = "```";
/** A markdown heading: its level, then its text. */
const HEADING = /^(#+)\s*(.*)$/;

/** A spec item where it is in its file's content. */
export interface Located {
  /** Where its first line is among the lines of the content. */
  index: number;
  /** Its number, e.g. `1.2.1`. */
  number: string;
  /**
   * The headings and the parent items it sits under, outermost first, joined with
   * `PATH_SEPARATOR`: each heading as its text, each parent item as its number.
   */
  path: string;
  /** Its lines: its own, then those up to the next item, such as a block of code. */
  body: string[];
}

/**
 * The items of a spec file's content, in order: each line starting with a number, outside
 * a block of code, with where it sits. A heading sits under the headings of a lower level
 * before it; an item sits under the headings before it and under the items before it, after
 * the last heading, that are less indented.
 */
export function outline(content: string): Located[] {
  const found: Located[] = [];
  const headings: { level: number; text: string }[] = [];
  const parents: { indent: number; number: string }[] = [];
  let fenced = false;
  lines(content).forEach((line, index) => {
    const fence = line.trimStart().startsWith(FENCE);
    const code = fenced || fence;
    fenced = fenced !== fence;
    const number = code ? undefined : numberOf(line);
    const heading = code ? null : HEADING.exec(line);
    const item = number !== undefined && isNumber(number) ? number : undefined;
    if (heading) {
      const level = (heading[1] ?? "").length;
      while ((headings[headings.length - 1]?.level ?? 0) >= level) {
        headings.pop();
      }
      parents.length = 0;
      if (item !== undefined) {
        found.push({ index, number: item, path: headings.map((each) => each.text).join(PATH_SEPARATOR), body: [line] });
      } else {
        found[found.length - 1]?.body.push(line);
      }
      headings.push({ level, text: (heading[2] ?? "").trim() });
      return;
    }
    if (item === undefined) {
      found[found.length - 1]?.body.push(line);
      return;
    }
    const indent = line.length - line.trimStart().length;
    while ((parents[parents.length - 1]?.indent ?? -1) >= indent) {
      parents.pop();
    }
    const path = [...headings.map((each) => each.text), ...parents.map((each) => each.number)].join(PATH_SEPARATOR);
    found.push({ index, number: item, path, body: [line] });
    parents.push({ indent, number: item });
  });
  return found;
}

/** A path as it is compared: without heading markers, case or runs of spaces. */
function normal(path: string): string {
  return path
    .split(">")
    .map((part) => part.replace(/#/g, "").replace(/\s+/g, " ").trim().toLowerCase())
    .filter((part) => part !== "")
    .join(PATH_SEPARATOR);
}

/** True when two paths name the same headings and parent items. */
export function samePath(a: string, b: string): boolean {
  return normal(a) === normal(b);
}

/**
 * The offending item of a fix in its file's content: the item of its number, under its
 * path when it gives one. Nothing when there is no such item, or when items of its number
 * sit under different paths and the fix does not say which: a fix is never applied to
 * another item of the same number.
 */
export function locate(fix: Fix, content: string): Located | undefined {
  const { path } = fix;
  const found = outline(content).filter((item) => item.number === fix.number && (path === undefined || samePath(item.path, path)));
  return new Set(found.map((item) => item.path)).size === 1 ? found[0] : undefined;
}

/** Where the offending item's line is among the lines of its file's content. */
function at(fix: Fix, content: string): number {
  return locate(fix, content)?.index ?? -1;
}

/** The offending line: the line of the item in its file's content, if it is there. */
export function offending(fix: Fix, content: string): string | undefined {
  return lines(content)[at(fix, content)];
}

/** Where the lines replacing an item start, after the first, as plan shows a fix. */
const REPLACING = "    -> ";

/**
 * The fix as plan shows it, as specs/plan/output.tpl does: what will happen to which item
 * then, when it is replaced, the offending line marked ~ and the line replacing it, or the
 * lines, one under the other, when it is replaced with several items. spec: cli-plan-plan-1.23
 */
export function show(fix: Fix, offending: string | undefined): string {
  const { file, number } = fix;
  const suggested = fix.suggested.trim();
  if (suggested === "") {
    return `  # ${file} ${number} will be deleted\n`;
  }
  const line = (offending ?? MISSING).trim();
  const replacing = lines(suggested)
    .map((each) => each.trim())
    .join(`\n${" ".repeat(REPLACING.length)}`);
  return `  # ${file} ${number} will be replaced\n  ~ ${line}\n${REPLACING}${replacing}\n`;
}

/** An item plan flags as plan shows it without --fix: the item, then its offending line. */
export function flagged(fix: Fix, offending: string | undefined): string {
  return `  # ${fix.file} ${fix.number} fails plan\n  ${(offending ?? MISSING).trim()}\n`;
}

/**
 * Applies the fix to its file's content: the offending line is replaced with the
 * suggested fix, each of its lines an item when it has several, or deleted. Returns
 * `undefined` when the item is not there. spec: cli-plan-plan-1.23
 */
export function apply(fix: Fix, content: string): string | undefined {
  const found = lines(content);
  const index = at(fix, content);
  if (index < 0) {
    return undefined;
  }
  found.splice(index, 1, ...(fix.suggested === "" ? [] : lines(fix.suggested)));
  const text = found.join("\n");
  return content.endsWith("\n") && text !== "" ? `${text}\n` : text;
}
