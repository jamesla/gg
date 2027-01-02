// Removes the bdds and evals of removed spec items.
// spec: cli-apply-apply-1.13
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { featureFiles } from "../test/bdd.ts";
import { EVALS_FILE, readEvals } from "../test/evals.ts";

const SCENARIO = /^\s*(Scenario|Scenario Outline|Scenario Template|Example):/;
const ID_TAG = /^@[a-z0-9-]+-\d+(\.\d+)*$/;

/** A feature's text without the scenarios covering only removed items, and without their tags. */
export function pruneFeature(text: string, removed: Set<string>): string {
  const lines = text.split("\n");
  const starts: number[] = [];
  lines.forEach((line, i) => {
    if (!SCENARIO.test(line)) return;
    let start = i;
    while (start > 0 && lines[start - 1]!.trim().startsWith("@")) start--;
    starts.push(start);
  });
  const drop = new Set<number>();
  starts.forEach((start, n) => {
    const end = n + 1 < starts.length ? starts[n + 1]! : lines.length;
    const tagLines: number[] = [];
    for (let i = start; i < end && lines[i]!.trim().startsWith("@"); i++) tagLines.push(i);
    const ids = tagLines.flatMap((i) => lines[i]!.trim().split(/\s+/)).filter((t) => ID_TAG.test(t)).map((t) => t.slice(1));
    const gone = ids.filter((id) => removed.has(id));
    if (gone.length === 0) return;
    if (gone.length === ids.length) {
      for (let i = start; i < end; i++) drop.add(i);
      return;
    }
    for (const i of tagLines) {
      const indent = /^\s*/.exec(lines[i]!)![0];
      lines[i] = indent + lines[i]!.trim().split(/\s+/).filter((t) => !gone.includes(t.slice(1))).join(" ");
    }
  });
  return lines.filter((_, i) => !drop.has(i)).join("\n").replace(/\n{3,}/g, "\n\n").replace(/\n*$/, "\n");
}

/** Removes the scenarios and evals of `removed` items, returning the files changed. */
export function pruneTests(root: string, removed: Set<string>): string[] {
  if (removed.size === 0) return [];
  const changed: string[] = [];
  for (const feature of featureFiles(root)) {
    const full = join(root, feature);
    const text = readFileSync(full, "utf8");
    const pruned = pruneFeature(text, removed);
    if (pruned === text) continue;
    changed.push(feature);
    if (!SCENARIO.test(pruned.split("\n").find((l) => SCENARIO.test(l)) ?? "")) rmSync(full);
    else writeFileSync(full, pruned);
  }
  const evals = readEvals(root);
  const kept = evals.filter((e) => !removed.has(e.spec));
  if (kept.length !== evals.length) {
    writeFileSync(join(root, EVALS_FILE), `${JSON.stringify({ evals: kept }, null, 2)}\n`);
    changed.push(EVALS_FILE);
  }
  return changed;
}
