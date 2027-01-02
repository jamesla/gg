// `gg apply`: writes the tests planned items lack, then has an agent generate src until `gg test`
// passes, and marks the items applied.
// spec: cli-apply-apply-1.1, cli-apply-apply-1.2, cli-apply-apply-1.3, cli-apply-apply-1.4, cli-apply-apply-1.5
// spec: cli-apply-apply-1.6, cli-apply-apply-1.7, cli-apply-apply-1.8, cli-apply-apply-1.9, cli-apply-apply-1.10
// spec: cli-apply-apply-1.11, cli-apply-apply-1.12, cli-apply-apply-1.13, cli-apply-apply-1.14
// spec: cli-apply-apply-3.1.1, cli-apply-apply-3.2.1, cli-apply-apply-3.3.1
import { join } from "node:path";
import type { Agent } from "../agent/agent.ts";
import { keep, readOnly } from "../protect/protect.ts";
import { itemIdOf, parseSpec, type SpecItem } from "../specs/specs.ts";
import { addItem, type Checker } from "../state/add.ts";
import { LOCKFILE, projectRows, type Row } from "../state/lock.ts";
import { removeItem } from "../state/rm.ts";
import type { TestSummary } from "../test/test.ts";
import { writeTests } from "../testgen/testgen.ts";
import { pruneTests } from "./prune.ts";
import { generatePrompt, reworkPrompt, SUMMARY_PROMPT } from "./prompts.ts";
import { formatBlockers, formatSummary, isBlocker, messageLines, parseBlocker, parseSummary, type Blocker, type Summary } from "./report.ts";
import { readFileSync } from "node:fs";

export interface ApplyOptions {
  force: boolean;
  verbose: boolean;
  fullRegressionSuite: boolean;
}

export interface ApplyDeps {
  agent: (onText: (text: string) => void, onVerbose?: (line: string) => void) => Promise<Agent>;
  /** Runs `gg test` quietly: every test with no ids, else the tests of those spec items. */
  test: (ids?: Set<string>) => Promise<TestSummary>;
  check: Checker;
  write: (text: string) => void;
  /** Milliseconds between progress updates. */
  progressMs: number;
  /** The most iterations to rework failing tests (config-config-3.5). */
  iterations?: number;
}

export const MAX_ITERATIONS = 3;

/** The ids of every item of the spec files with planned or removed items, and of the removed items. */
export function scopeOf(root: string, rows: Row[]): Set<string> {
  const files = new Set(rows.filter((r) => r.state === "planned" || r.state === "removed").map((r) => r.file));
  const ids = new Set<string>();
  for (const file of files) {
    let items: SpecItem[] = [];
    try {
      items = parseSpec(file, readFileSync(join(root, file), "utf8"));
    } catch {
      items = [];
    }
    for (const item of items) ids.add(itemIdOf(item));
  }
  for (const r of rows) if (r.state === "removed") ids.add(itemIdOf(r));
  return ids;
}

export function failuresOf(summary: TestSummary): string {
  return summary.suites
    .filter((s) => s.failures.length > 0)
    .map((s) => [`# ${s.name}`, ...s.failures].join("\n"))
    .join("\n\n");
}

/** Runs apply, returning its exit code; the caller waits for a keypress. */
export async function apply(root: string, options: ApplyOptions, deps: ApplyDeps): Promise<number> {
  const out = (line: string) => deps.write(`${line}\n`);
  const rows = projectRows(root);
  const drifted = rows.filter((r) => r.state === "added" || r.state === "modified");
  if (drifted.length > 0 && !options.force) {
    for (const r of drifted) out(`⏺ gg: ${r.file} ${r.number} is ${r.state}, so run \`gg plan\` first, or \`gg apply --force\`.`);
    return 1;
  }
  const planned = rows.filter((r) => r.state === "planned" && r.item).map((r) => r.item!);
  const removedRows = rows.filter((r) => r.state === "removed");
  const removed = removedRows.map((r) => itemIdOf(r));
  const scope = options.fullRegressionSuite ? undefined : scopeOf(root, rows);
  const specs = [...new Set(rows.filter((r) => r.state === "planned" || r.state === "removed").map((r) => r.file))];

  const blockers: Blocker[] = [];
  let summary: Summary | undefined;
  let phase = "writing tests";
  let messages = 0;
  let lastTests: TestSummary | undefined;
  let iterations = 0;
  const started = Date.now();
  const onText = (text: string) => {
    if (isBlocker(text)) {
      blockers.push(parseBlocker(text));
      return;
    }
    const found = parseSummary(text);
    if (found) summary = found;
    for (const line of messageLines(text)) {
      messages++;
      out(line);
    }
  };
  const progress = setInterval(() => {
    const minutes = Math.round((Date.now() - started) / 60000);
    const tests = lastTests
      ? `${lastTests.passed} of ${lastTests.passed + lastTests.failed} tests passing`
      : "no tests run yet";
    out("");
    out("==============================");
    out("progress update");
    out("==============================");
    out(`>> ${phase}, ${minutes} minutes in, ${messages} messages so far, ${tests}.`);
    out("");
  }, deps.progressMs);

  const restoreSpecs = readOnly(join(root, "specs"));
  const restoreLock = keep(join(root, LOCKFILE));
  let agent: Agent | undefined;
  let ok = false;
  try {
    pruneTests(root, new Set(removed));
    agent = await deps.agent(onText, options.verbose ? out : undefined);
    if (planned.length > 0) await writeTests(root, agent, planned, () => {});
    phase = "generating src";
    summary = undefined;
    await agent.prompt(generatePrompt(planned, removed, specs, options.fullRegressionSuite));
    for (let asked = 0; summary === undefined && asked < 2; asked++) await agent.prompt(SUMMARY_PROMPT);
    if (summary === undefined) {
      blockers.push({ items: [], lines: ["the agent stopped without a summary"] });
    }
    while ((summary as Summary | undefined)?.ok) {
      phase = `testing (iteration ${iterations + 1})`;
      lastTests = await deps.test(scope);
      iterations++;
      out(`⏺ gg test: ${lastTests.passed} tests passed, ${lastTests.failed} failed.`);
      if (lastTests.ok) {
        ok = true;
        break;
      }
      if (iterations >= (deps.iterations ?? MAX_ITERATIONS)) {
        blockers.push({
          items: [],
          lines: [`tests still fail after ${iterations} iterations:`, ...failuresOf(lastTests).split("\n").filter((l) => l.startsWith("  - ")).map((l) => l.trim())],
        });
        break;
      }
      phase = "reworking src";
      summary = undefined;
      await agent.prompt(reworkPrompt(failuresOf(lastTests)));
      for (let asked = 0; summary === undefined && asked < 2; asked++) await agent.prompt(SUMMARY_PROMPT);
      if (summary === undefined) blockers.push({ items: [], lines: ["the agent stopped without a summary"] });
    }
  } catch (error) {
    out(`⏺ gg: ${error instanceof Error ? error.message : String(error)}`);
    ok = false;
  } finally {
    clearInterval(progress);
    agent?.dispose();
    restoreLock();
    restoreSpecs();
  }

  const bdd = lastTests?.suites.find((s) => s.name === "bdd");
  const final: Summary = {
    ok,
    specs: summary?.specs ?? 0,
    files: summary?.files ?? 0,
    passed: bdd && bdd.passed + bdd.failed > 0 ? bdd.passed : (summary?.passed ?? 0),
    failed: bdd && bdd.passed + bdd.failed > 0 ? bdd.failed : (summary?.failed ?? 0),
    iterations: Math.max(iterations, summary?.iterations ?? 0),
  };
  if (ok) {
    for (const item of planned) await addItem(root, item.file, item.number, { path: item.path, applied: true }, deps.check);
    for (const r of removedRows) removeItem(root, r.file, r.number, r.path);
    out("");
    out(formatSummary(final));
    return 0;
  }
  out("");
  out(formatSummary(final));
  const lines = formatBlockers(blockers);
  if (lines.length > 0) {
    out("");
    for (const line of lines) out(line);
  }
  return 1;
}
