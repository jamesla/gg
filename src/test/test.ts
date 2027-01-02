// `gg test`: runs the unit tests, bdds and evals in parallel, and reports them as per ./output.tpl.
// spec: cli-test-test-1.1, cli-test-test-1.3, cli-test-test-1.4, cli-test-test-3.1, cli-test-test-3.2
// spec: cli-test-test-3.3, cli-test-test-3.4, config-config-1.3
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, isStubbed, readEvals, type Eval, type EvalResult } from "./evals.ts";
import { featureFiles, scenariosOf, type Scenario, type ScenarioResult } from "./bdd.ts";
import { Pool } from "./pool.ts";
import type { UnitResult } from "./unit.ts";

export type SuiteName = "unit" | "bdd" | "evals";

export interface TestOptions {
  suites: SuiteName[];
  /** Runs only the tests of this spec item. */
  spec?: string;
  /** Runs only the tests of these spec items. */
  ids?: Set<string>;
  parallel: number;
  evalTokens: number;
}

export interface TestDeps {
  unit: (root: string, ids?: Set<string>) => Promise<UnitResult>;
  scenario: (root: string, scenario: Scenario) => Promise<ScenarioResult>;
  evaluate: (e: Eval, limit: number) => Promise<EvalResult>;
}

export interface SuiteSummary {
  name: SuiteName;
  ok: boolean;
  passed: number;
  failed: number;
  /** The failures section's lines for this suite. */
  failures: string[];
  /** The stubbed warning's lines for this suite. */
  stubbed: string[];
}

export interface TestSummary {
  ok: boolean;
  suites: SuiteSummary[];
  passed: number;
  failed: number;
}

const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const label = (name: SuiteName) => `⏺ ${name.padEnd(7)}`;
const indent = (text: string, prefix: string) =>
  text
    .split("\n")
    .filter((l) => l.trim() !== "")
    .slice(0, 6)
    .map((l) => `${prefix}${l}`);

function selected(ids: string[], options: TestOptions): boolean {
  if (options.spec !== undefined && !ids.includes(options.spec)) return false;
  if (options.ids !== undefined && !ids.some((id) => options.ids!.has(id))) return false;
  return true;
}

function unitIds(options: TestOptions): Set<string> | undefined {
  if (options.spec === undefined) return options.ids;
  if (options.ids === undefined || options.ids.has(options.spec)) return new Set([options.spec]);
  return new Set();
}

async function unitSuite(root: string, options: TestOptions, deps: TestDeps, pool: Pool, write: (l: string) => void): Promise<SuiteSummary> {
  const result = await pool.run(() => deps.unit(root, unitIds(options)));
  const lines = [`${label("unit")}${result.ok ? "passed" : "failed"}  ${result.passed} passed, ${result.failed.length} failed (${secs(result.ms)})`];
  for (const f of result.failed) lines.push(`  ⎿ ${f.name}`, `    ${indent(f.message, "").join(" ")}`);
  write(lines.join("\n"));
  return {
    name: "unit",
    ok: result.ok,
    passed: result.passed,
    failed: result.failed.length || (result.ok ? 0 : 1),
    failures: result.failed.map((f) => `  - ${f.name}`),
    stubbed: [],
  };
}

async function bddSuite(root: string, options: TestOptions, deps: TestDeps, pool: Pool, write: (l: string) => void): Promise<SuiteSummary> {
  const byFeature = featureFiles(root)
    .map((feature) => scenariosOf(feature, readFileSync(join(root, feature), "utf8")).filter((s) => selected(s.tags, options)))
    .filter((scenarios) => scenarios.length > 0);
  write(`${label("bdd")}running ${byFeature.length} features`);
  const start = Date.now();
  const summary: SuiteSummary = { name: "bdd", ok: true, passed: 0, failed: 0, failures: [], stubbed: [] };
  await Promise.all(
    byFeature.map(async (scenarios) => {
      const featureStart = Date.now();
      const results = await Promise.all(scenarios.map((s) => pool.run(() => deps.scenario(root, s))));
      const feature = scenarios[0]!.feature;
      const failed = scenarios.map((s, i) => [s, results[i]!] as const).filter(([, r]) => !r.ok);
      const lines = [`${label("bdd")}${feature} ${failed.length === 0 ? "passed" : "failed"} (${secs(Date.now() - featureStart)})`];
      for (const [s, r] of failed) {
        lines.push(`  ⎿ ${s.name}`);
        if (r.step) lines.push(`    ${r.step}`);
        if (r.message) lines.push(...indent(r.message, "    "));
        summary.failures.push(`  - ${feature}: ${s.name}`);
      }
      for (const s of scenarios) if (s.tags.includes("stubbed")) summary.stubbed.push(`  - ${feature}: ${s.name}`);
      summary.passed += scenarios.length - failed.length;
      summary.failed += failed.length;
      write(lines.join("\n"));
    }),
  );
  summary.ok = summary.failed === 0;
  write(`${label("bdd")}${summary.ok ? "passed" : "failed"}  ${summary.passed} passed, ${summary.failed} failed (${secs(Date.now() - start)})`);
  return summary;
}

async function evalsSuite(root: string, options: TestOptions, deps: TestDeps, pool: Pool, write: (l: string) => void): Promise<SuiteSummary> {
  const evals = readEvals(root).filter((e) => selected([e.spec], options));
  write(`${label("evals")}running ${evals.length} evals`);
  const start = Date.now();
  const summary: SuiteSummary = { name: "evals", ok: true, passed: 0, failed: 0, failures: [], stubbed: [] };
  await Promise.all(
    evals.map(async (e) => {
      const r = await pool.run(() => deps.evaluate(e, options.evalTokens));
      const name = `${e.spec} ${describe(e)}`;
      const lines = [`${label("evals")}${name} ${r.ok ? "passed" : "failed"} (${secs(r.ms)}, ${r.tokens} tokens)`];
      if (r.ok) summary.passed++;
      else {
        summary.failed++;
        lines.push(`  ⎿ ${r.why ?? "failed"}`);
        summary.failures.push(`  - ${name}`, `    why: ${r.why ?? "failed"}`);
      }
      if (isStubbed(e)) summary.stubbed.push(`  - ${name}`);
      write(lines.join("\n"));
    }),
  );
  summary.ok = summary.failed === 0;
  write(`${label("evals")}${summary.ok ? "passed" : "failed"}  ${summary.passed} passed, ${summary.failed} failed (${secs(Date.now() - start)})`);
  return summary;
}

/** The results table, failures, stubbed warning and summary line that end the output. */
export function report(summary: TestSummary): string {
  const lines = ["", "suite  result  passed  failed"];
  for (const s of summary.suites) {
    lines.push(`${s.name.padEnd(7)}${(s.ok ? "passed" : "failed").padEnd(8)}${String(s.passed).padEnd(8)}${s.failed}`);
  }
  const failing = summary.suites.filter((s) => s.failures.length > 0);
  for (const s of failing) lines.push("", `  # ${s.name}`, ...s.failures);
  const stubbed = summary.suites.filter((s) => s.stubbed.length > 0);
  if (stubbed.length > 0) {
    lines.push("", "Warning: stubbed, may not be representative of the real endpoint.");
    for (const s of stubbed) lines.push("", `  # ${s.name}`, ...s.stubbed);
  }
  const passedSuites = summary.suites.filter((s) => s.ok).length;
  lines.push(
    "",
    `Test: ${summary.ok ? "success" : "failure"}. ${passedSuites} of ${summary.suites.length} suites passed, ${summary.passed} tests passed, ${summary.failed} failed.`,
  );
  return lines.join("\n");
}

export async function runTests(root: string, options: TestOptions, deps: TestDeps, write: (line: string) => void): Promise<TestSummary> {
  const pool = new Pool(options.parallel);
  const runs: Promise<SuiteSummary>[] = [];
  if (options.suites.includes("unit")) {
    write(`${label("unit")}running`);
    runs.push(unitSuite(root, options, deps, pool, write));
  }
  if (options.suites.includes("bdd")) runs.push(bddSuite(root, options, deps, pool, write));
  if (options.suites.includes("evals")) runs.push(evalsSuite(root, options, deps, pool, write));
  const suites = await Promise.all(runs);
  return {
    ok: suites.every((s) => s.ok),
    suites,
    passed: suites.reduce((n, s) => n + s.passed, 0),
    failed: suites.reduce((n, s) => n + s.failed, 0),
  };
}
