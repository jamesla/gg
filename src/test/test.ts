// `gg test`: the project's test harness. It runs its unit tests, bdds and evals, each as
// the project's stack runs them, streaming a progress line as each suite starts and ends,
// as each bdd feature and each eval ends, then shows one table of their results, what
// failed in each, then a summary. The suites keep their temporary files in a directory of
// the run, which is deleted once they complete.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";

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

/** The time now, in milliseconds. */
export type Clock = () => number;

/** How often gg test reads what cucumber has reported so far, in milliseconds. */
const POLL_MS = 100;

/**
 * Where the suites of a run keep their temporary files: the directory the variables name,
 * which programs make their temporary files in.
 */
interface Temp {
  dir: string;
  env: Record<string, string>;
}

/** A new directory for the temporary files of a run of the suites. */
function tempOf(): Temp {
  const dir = mkdtempSync(join(tmpdir(), "gg-test-"));
  return { dir, env: { TMPDIR: dir, TMP: dir, TEMP: dir } };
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

/** A feed of text, as it comes, that passes on each whole line once its end has come. */
export function lineFeed(onLine: (line: string) => void): (text: string) => void {
  let partial = "";
  return (text) => {
    const lines = `${partial}${text}`.split("\n");
    partial = lines.pop() as string;
    lines.forEach(onLine);
  };
}

/** Seconds since `start`, as gg shows a duration. */
function seconds(now: Clock, start: number): string {
  return `${((now() - start) / 1000).toFixed(1)}s`;
}

/** Shows the progress of a suite: a line starting with the suite's name. */
type Say = (text: string) => void;

function progress(suite: Suite, out: Write): Say {
  return (text) => out(`⏺ ${suite.padEnd(7)}${text}\n`);
}

/** The scenarios of a bdd feature that have ended, as cucumber reported them. */
interface Feature {
  uri: string;
  start: number;
  failed: boolean;
}

/**
 * Follows cucumber's messages, one json object a line, as cucumber reports them: shows how
 * many features run once the run starts, and each feature once its scenarios have ended,
 * and keeps the result of each scenario. A scenario passes when every one of its steps,
 * hooks included, passed.
 */
export class BddProgress {
  readonly result: Result = { suite: "bdd", passed: 0, failed: 0, failures: [] };
  private started = false;
  private readonly pickles = new Map<string, { uri: string; name: string }>();
  private readonly testCases = new Map<string, string>();
  private readonly running = new Map<string, { uri: string; name: string; failed: boolean }>();
  private feature: Feature | undefined;

  constructor(
    private readonly say: Say,
    private readonly now: Clock,
  ) {}

  /** Takes in a line of cucumber's messages. */
  message(line: string): void {
    let message: Record<string, Record<string, unknown>>;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const { pickle, testRunStarted, testCase, testCaseStarted, testStepFinished, testCaseFinished, testRunFinished } = message;
    if (pickle) {
      this.pickles.set(pickle.id as string, { uri: pickle.uri as string, name: pickle.name as string });
    } else if (testRunStarted) {
      this.start();
    } else if (testCase) {
      this.testCases.set(testCase.id as string, testCase.pickleId as string);
    } else if (testCaseStarted) {
      const scenario = this.pickles.get(this.testCases.get(testCaseStarted.testCaseId as string) ?? "") ?? { uri: "", name: "" };
      if (this.feature?.uri !== scenario.uri) {
        this.endFeature();
        this.feature = { uri: scenario.uri, start: this.now(), failed: false };
      }
      this.running.set(testCaseStarted.id as string, { ...scenario, failed: false });
    } else if (testStepFinished) {
      const scenario = this.running.get(testStepFinished.testCaseStartedId as string);
      const status = (testStepFinished.testStepResult as { status?: string } | undefined)?.status;
      if (scenario && status !== "PASSED") {
        scenario.failed = true;
      }
    } else if (testCaseFinished) {
      this.endScenario(testCaseFinished);
    } else if (testRunFinished) {
      this.end();
    }
  }

  /** Shows how many features run, once. */
  private start(): void {
    if (!this.started) {
      this.started = true;
      this.say(`running ${new Set([...this.pickles.values()].map((pickle) => pickle.uri)).size} features`);
    }
  }

  private endScenario(finished: Record<string, unknown>): void {
    const id = finished.testCaseStartedId as string;
    const scenario = this.running.get(id);
    this.running.delete(id);
    if (!scenario || finished.willBeRetried === true) {
      return;
    }
    if (scenario.failed) {
      this.result.failed++;
      this.result.failures.push(`${scenario.uri}: ${scenario.name}`);
      if (this.feature) {
        this.feature.failed = true;
      }
    } else {
      this.result.passed++;
    }
  }

  private endFeature(): void {
    if (this.feature) {
      this.say(`${this.feature.uri} ${this.feature.failed ? "failed" : "passed"} (${seconds(this.now, this.feature.start)})`);
      this.feature = undefined;
    }
  }

  /** Ends the run: shows the feature still running, and how many features ran if that was never shown. */
  end(): void {
    this.start();
    this.endFeature();
  }
}

/**
 * Follows the eval harness's stdout as it comes: shows how many evals run once the harness
 * says (`1..<n>`), and each eval once its row of the table comes.
 */
export class EvalsProgress {
  private count: number | undefined;
  private rows = 0;
  private table = false;
  private last: number;

  constructor(
    private readonly say: Say,
    private readonly now: Clock,
  ) {
    this.last = now();
  }

  /** Takes in a line of the harness's stdout. */
  line(line: string): void {
    const plan = /^1\.\.(\d+)$/.exec(line);
    if (plan && this.count === undefined) {
      this.count = Number(plan[1]);
      this.say(`running ${this.count} evals`);
    } else if (/^EVAL +RESULT +DESCRIPTION$/.test(line)) {
      this.table = true;
    } else {
      const row = /^(\S+) +(passed|failed) +(.*)$/.exec(line);
      if (row && this.table) {
        this.rows++;
        this.say(`${row[1]} ${row[3]} ${row[2]} (${seconds(this.now, this.last)})`);
        this.last = this.now();
      }
    }
  }

  /** Ends the run: shows how many evals ran if the harness never said. */
  end(): void {
    if (this.count === undefined) {
      this.count = this.rows;
      this.say(`running ${this.count} evals`);
    }
  }
}

/** Runs cucumber, following the messages it reports, as it reports them, from the file it writes them to. */
async function runBdds(root: string, run: Run, say: Say, now: Clock, temp: Temp): Promise<Result> {
  const report = join(temp.dir, "cucumber.ndjson");
  const args = ["x", "cucumber-js", "--format", `message:${report}`];
  const followed = new BddProgress(say, now);
  const feed = lineFeed((line) => followed.message(line));
  const decoder = new StringDecoder("utf8");
  let read = 0;
  const poll = () => {
    let bytes: Buffer;
    try {
      bytes = readFileSync(report);
    } catch {
      return; // Nothing reported yet.
    }
    feed(decoder.write(bytes.subarray(read)));
    read = bytes.length;
  };
  const timer = setInterval(poll, POLL_MS);
  const ran = await run("bun", args, root, undefined, temp.env);
  clearInterval(timer);
  poll();
  feed("\n");
  followed.end();
  return ended(followed.result, ran, "bun", args);
}

/** Runs a suite of the project in `root`, as the project's stack runs it, showing its progress. */
async function runSuite(suite: Suite, root: string, run: Run, say: Say, now: Clock, temp: Temp): Promise<Result> {
  if (suite === "unit") {
    say("running");
    const args = ["test"];
    const ran = await run("bun", args, root, undefined, temp.env);
    return ended(unitResult(ran), ran, "bun", args);
  }
  if (suite === "bdd") {
    return runBdds(root, run, say, now, temp);
  }
  const args = ["src/test/evals.ts"];
  const followed = new EvalsProgress(say, now);
  const feed = lineFeed((line) => followed.line(line));
  const ran = await run("bun", args, root, feed, temp.env);
  feed("\n");
  followed.end();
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
 * What gg test shows once the suites have run: a table of the suites' results, what
 * failed in each suite that failed, then a summary.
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
 * `root`, streaming their progress, then shows their results. The temporary files the
 * suites create are deleted once they complete. Returns the exit code: failure unless
 * every suite passed.
 */
export async function test(run: Run, root: string, only: Suite[], out: Write, now: Clock = Date.now): Promise<number> {
  const results: Result[] = [];
  out("\n");
  const temp = tempOf();
  try {
    for (const suite of SUITES.filter((suite) => only.length === 0 || only.includes(suite))) {
      const say = progress(suite, out);
      const start = now();
      const result = await runSuite(suite, root, run, say, now, temp);
      say(`${(passed(result) ? "passed" : "failed").padEnd(8)}${result.passed} passed, ${result.failed} failed (${seconds(now, start)})`);
      results.push(result);
    }
  } finally {
    rmSync(temp.dir, { recursive: true, force: true });
  }
  out(report(results));
  return results.every(passed) ? EXIT_OK : EXIT_FAILURE;
}
