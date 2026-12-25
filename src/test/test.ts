// `gg test`: the project's test harness. It runs its unit tests, bdds and evals, each as
// the project's stack runs them, and shows one table of their results, what failed in
// each, then a summary.

import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Write } from "../agent/log";
import { EXIT_FAILURE, EXIT_OK } from "../cli/exit";
import type { Ran, Run } from "./run";

/** The suites of a project, in the order gg test runs and shows them. */
export const SUITES = ["unit", "bdd", "evals"] as const;
export type Suite = (typeof SUITES)[number];

/** How a suite ended: how many of its tests passed and failed, and what failed. */
export interface Result {
  suite: Suite;
  passed: number;
  failed: number;
  failures: string[];
}

/** A command line, as gg shows it. */
function shown(command: string, args: string[]): string {
  return `\`${[command, ...args].join(" ")}\``;
}

/**
 * A suite that failed without saying which of its tests did, e.g. as it could not run,
 * fails with what its program said.
 */
function ended(result: Result, ran: Ran, command: string, args: string[]): Result {
  if (ran.code === 0 || result.failed > 0) {
    return result;
  }
  const said = `${ran.stderr}${ran.stdout}`.trim().split("\n").pop() ?? "";
  const how = ran.code === null ? "did not run" : `exited with ${ran.code}`;
  return { ...result, failures: [...result.failures, `${shown(command, args)} ${how}${said === "" ? "" : `: ${said.trim()}`}`] };
}

/** The unit tests' results, from what `bun test` writes: `(fail) <name>` per failure, then ` <n> pass`. */
export function unitResult(ran: Ran): Result {
  const output = `${ran.stdout}\n${ran.stderr}`;
  const count = (word: string) => Number(new RegExp(`^ *(\\d+) ${word}$`, "m").exec(output)?.[1] ?? 0);
  const failures = [...output.matchAll(/^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/gm)].map((found) => found[1] as string);
  return { suite: "unit", passed: count("pass"), failed: count("fail"), failures };
}

/** A feature of cucumber's json report: its scenarios and the results of their steps. */
interface Feature {
  uri: string;
  elements?: { name: string; type: string; steps?: { result?: { status: string } }[] }[];
}

/**
 * The bdds' results, from cucumber's json report: a scenario passes when each of its
 * steps, hooks included, passed. A failure is shown as `<feature file>: <scenario>`.
 */
export function bddResult(report: string): Result {
  let features: Feature[] = [];
  try {
    features = JSON.parse(report);
  } catch {
    // No report: cucumber did not run, which its exit code says.
  }
  const result: Result = { suite: "bdd", passed: 0, failed: 0, failures: [] };
  const sorted = [...(Array.isArray(features) ? features : [])].sort((a, b) => a.uri.localeCompare(b.uri));
  for (const feature of sorted) {
    for (const scenario of (feature.elements ?? []).filter((element) => element.type === "scenario")) {
      if ((scenario.steps ?? []).every((step) => step.result?.status === "passed")) {
        result.passed++;
      } else {
        result.failed++;
        result.failures.push(`${feature.uri}: ${scenario.name}`);
      }
    }
  }
  return result;
}

/** The evals' results, from the table the eval harness writes: `<number>  <passed|failed>  <description>`. */
export function evalsResult(ran: Ran): Result {
  const result: Result = { suite: "evals", passed: 0, failed: 0, failures: [] };
  const [, table = ""] = ran.stdout.split(/^EVAL +RESULT +DESCRIPTION$/m);
  for (const [, number, outcome, description] of table.matchAll(/^(\S+) +(passed|failed) +(.*)$/gm)) {
    if (outcome === "passed") {
      result.passed++;
    } else {
      result.failed++;
      result.failures.push(`${number} ${description}`);
    }
  }
  return result;
}

/** Runs a suite of the project in `root`, as the project's stack runs it. */
async function runSuite(suite: Suite, root: string, run: Run): Promise<Result> {
  if (suite === "unit") {
    const args = ["test"];
    const ran = await run("bun", args, root);
    return ended(unitResult(ran), ran, "bun", args);
  }
  if (suite === "bdd") {
    const report = join(tmpdir(), `gg-test-${process.pid}-${Date.now()}.json`);
    const args = ["x", "cucumber-js", "--format", `json:${report}`];
    const ran = await run("bun", args, root);
    let json = "";
    try {
      json = readFileSync(report, "utf8");
      rmSync(report);
    } catch {
      // No report: cucumber did not run, which its exit code says.
    }
    return ended(bddResult(json), ran, "bun", args);
  }
  const args = ["src/test/evals.ts"];
  const ran = await run("bun", args, root);
  return ended(evalsResult(ran), ran, "bun", args);
}

/** Whether a suite passed: none of its tests failed, nor did it. */
function passed(result: Result): boolean {
  return result.failed === 0 && result.failures.length === 0;
}

/** Columns, each as wide as its widest cell and two spaces apart. */
function columns(rows: string[][]): string {
  const widths = (rows[0] ?? []).map((_, at) => Math.max(...rows.map((row) => (row[at] ?? "").length)));
  const line = (row: string[]) => row.map((cell, at) => (at === row.length - 1 ? cell : cell.padEnd((widths[at] ?? 0) + 2))).join("");
  return rows.map((row) => `${line(row)}\n`).join("");
}

/**
 * What gg test shows: a table of the suites' results, what failed in each suite that
 * failed, then a summary.
 */
export function report(results: Result[]): string {
  const rows = results.map((result) => [result.suite, passed(result) ? "passed" : "failed", `${result.passed}`, `${result.failed}`]);
  const table = columns([["suite", "result", "passed", "failed"], ...rows]);
  const sections = results
    .filter((result) => result.failures.length > 0)
    .map((result) => `  # ${result.suite}\n${result.failures.map((failure) => `  - ${failure}\n`).join("")}\n`);
  const suites = results.filter(passed).length;
  const sum = (count: (result: Result) => number) => results.reduce((total, result) => total + count(result), 0);
  const outcome = suites === results.length ? "success" : "failure";
  const summary = `Test: ${outcome}. ${suites} of ${results.length} suites passed, ${sum((r) => r.passed)} tests passed, ${sum((r) => r.failed)} failed.\n`;
  return `\n${table}\n${sections.join("")}${summary}`;
}

/**
 * Runs the suites `only` names, or every suite when it names none, of the project in
 * `root`, and shows their results. Returns the exit code: failure unless every suite passed.
 */
export async function test(run: Run, root: string, only: Suite[], out: Write): Promise<number> {
  const results: Result[] = [];
  for (const suite of SUITES.filter((suite) => only.length === 0 || only.includes(suite))) {
    results.push(await runSuite(suite, root, run));
  }
  out(report(results));
  return results.every(passed) ? EXIT_OK : EXIT_FAILURE;
}
