// `gg state add`: checks a spec item, then adds it to the lockfile as planned, or applied.
// spec: cli-state-add-add-1.1, cli-state-add-add-1.1.4, cli-state-add-add-1.2, cli-state-add-add-1.3, cli-state-add-add-1.4
// spec: cli-state-add-add-3.1.1, cli-state-add-add-3.2.1, cli-state-state-1.3, cli-state-state-1.4
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Verdict } from "../check/check.ts";
import { hashOf, numberingErrors, parseSpec, specFiles, type SpecItem } from "../specs/specs.ts";
import { readLock, sameItem, writeLock } from "./lock.ts";

export type Checker = (item: SpecItem, files: { file: string; content: string }[]) => Promise<Verdict>;

export interface AddOptions {
  path?: string;
  applied?: boolean;
}

export type AddResult = { ok: true; item: SpecItem } | { ok: false; item?: SpecItem; reason: string; suggestion?: string };

/** The one item of `file` numbered `number`, under `path` when given. */
export function findItem(root: string, file: string, number: string, path?: string): SpecItem {
  const full = join(root, file);
  if (!existsSync(full)) throw new Error(`${file} does not exist`);
  const found = parseSpec(file, readFileSync(full, "utf8")).filter(
    (item) => item.number === number && (path === undefined || item.path === path),
  );
  if (found.length === 0) throw new Error(`${file} has no item ${number}${path === undefined ? "" : ` under '${path}'`}`);
  if (found.length > 1) {
    throw new Error(`${file} repeats ${number}; name the one to add with --path, e.g. --path '${found[0]!.path}'`);
  }
  return found[0]!;
}

export async function addItem(root: string, file: string, number: string, options: AddOptions, check: Checker): Promise<AddResult> {
  const item = findItem(root, file, number, options.path);
  const content = readFileSync(join(root, file), "utf8");
  const misnumbered = numberingErrors(parseSpec(file, content)).find((e) => e.item.line === item.line);
  if (misnumbered) {
    return {
      ok: false,
      item,
      reason: `${item.number} is misnumbered`,
      suggestion: `renumber ${item.number} as ${misnumbered.expected}`,
    };
  }
  const entries = readLock(root);
  const hash = hashOf(item.raw);
  const index = entries.findIndex((e) => sameItem(e, item));
  const checked = index >= 0 && entries[index]!.specHash === hash;
  if (!checked && !item.heading) {
    const files = specFiles(root).map((f) => ({ file: f, content: readFileSync(join(root, f), "utf8") }));
    const verdict = await check(item, files);
    if (!verdict.ok) {
      return verdict.suggestion === undefined
        ? { ok: false, item, reason: verdict.reason ?? "rejected" }
        : { ok: false, item, reason: verdict.reason ?? "rejected", suggestion: verdict.suggestion };
    }
  }
  const entry = { specFile: item.file, specHash: hash, specNumber: item.number, specPath: item.path } as {
    specFile: string;
    specHash: string;
    specNumber: string;
    specPath: string;
    appliedHash?: string;
  };
  if (options.applied) entry.appliedHash = hash;
  else if (checked && entries[index]!.appliedHash === hash) entry.appliedHash = hash;
  if (index >= 0) entries[index] = entry;
  else entries.push(entry);
  writeLock(root, entries);
  return { ok: true, item };
}

/** The lines gg shows for a rejected item. */
export function rejectionLines(file: string, number: string, result: { reason: string; suggestion?: string }): string[] {
  const lines = [`gg: ${file} ${number} ${result.reason}`];
  if (result.suggestion) lines.push(`gg: suggestion: ${result.suggestion}`);
  return lines;
}
