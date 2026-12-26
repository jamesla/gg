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

/** One fix suggested by plan, as its output schema describes it. */
export interface Fix {
  /** `specFile`: path of the spec file, relative to the project root. */
  file: string;
  /** `specNumber`: number of the offending item within the file. */
  number: string;
  /** `suggestedFix`: the line to replace the item with. Empty to delete the item. */
  suggested: string;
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
  const { specFile: file, specNumber: number, suggestedFix: suggested } = item;
  if (typeof file !== "string" || typeof number !== "string" || number === "" || typeof suggested !== "string") {
    return undefined;
  }
  return { file, number, suggested };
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

/** The properties of a fix in plan's output: all are required, and there are no others. */
const PROPERTIES = ["specFile", "specNumber", "suggestedFix"];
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
 * object with the properties in `PROPERTIES`, all strings, and no others. Empty when it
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
    for (const key of Object.keys(item).filter((key) => !PROPERTIES.includes(key))) {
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

/** Where the offending item's line is among the lines of its file's content. */
function at(fix: Fix, content: string[]): number {
  return content.findIndex((line) => numberOf(line) === fix.number);
}

/** The offending line: the line of the item in its file's content, if it is there. */
export function offending(fix: Fix, content: string): string | undefined {
  const found = lines(content);
  return found[at(fix, found)];
}

/**
 * The fix as plan shows it, as specs/plan/output.tpl does: what will happen to which item
 * then, when it is replaced, the offending line marked ~ and the line replacing it.
 */
export function show(fix: Fix, offending: string | undefined): string {
  const { file, number } = fix;
  const suggested = fix.suggested.trim();
  if (suggested === "") {
    return `  # ${file} ${number} will be deleted\n`;
  }
  const line = (offending ?? MISSING).trim();
  return `  # ${file} ${number} will be replaced\n  ~ ${line}\n    -> ${suggested}\n`;
}

/** An item plan flags as plan shows it without --fix: the item, then its offending line. */
export function flagged(fix: Fix, offending: string | undefined): string {
  return `  # ${fix.file} ${fix.number} fails plan\n  ${(offending ?? MISSING).trim()}\n`;
}

/**
 * Applies the fix to its file's content: the offending line is replaced with the
 * suggested fix, or deleted. Returns `undefined` when the item is not there.
 */
export function apply(fix: Fix, content: string): string | undefined {
  const found = lines(content);
  const index = at(fix, found);
  if (index < 0) {
    return undefined;
  }
  found.splice(index, 1, ...(fix.suggested === "" ? [] : [fix.suggested]));
  const text = found.join("\n");
  return content.endsWith("\n") && text !== "" ? `${text}\n` : text;
}
