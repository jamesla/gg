// `gg test`: the project's test harness. It runs its unit tests, bdds and evals, each as
// the project's stack runs them, streaming a progress line as each suite starts and ends,
// as each bdd feature and each eval ends, then shows one table of their results, what
// failed in each, then a summary. The suites keep their temporary files in a directory of
// the run, which is deleted once they complete. Given a spec, each suite runs only the
// tests of that spec: its bdd feature, its evals, and the unit tests of its feature folder.
// The evals are those of the specs' evals sections, each a prompt to an agent of the pi sdk,
// graded, never run by an eval harness of the project's own.

import { chmodSync, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { StringDecoder } from "node:string_decoder";

import type { Write } from "../agent/log";
import { EXIT_FAILURE, EXIT_OK } from "../cli/exit";
import { readConfig } from "../config/config";
import { type Grader, runGraded } from "./graded";
import type { Ran, Run } from "./run";

/** The suites of a project, in the order gg test runs and shows them. */
export const SUITES = ["unit", "bdd", "evals"] as const;
export type Suite = (typeof SUITES)[number];

/** The flag of `gg test` that runs each suite on its own. */
export const SUITE_FLAGS: Record<Suite, string> = { unit: "unit", bdd: "bdd", evals: "evals" };

/** A spec whose tests alone are run: its file, its name and its bdd feature. */
export interface Spec {
  /** The spec file, relative to the project root, e.g. `specs/cli/plan/plan.md`. */
  file: string;
  /** Its name: its path under `specs/` joined with `-`, e.g. `cli-plan-plan`, which its evals' ids start with. */
  name: string;
  /** Its bdd feature, e.g. `tests/bdd/features/cli/plan/plan.feature`. */
  feature: string;
  /** The names of the folders its unit tests may be in, the closest first: its own name, then its parent directories'. */
  folders: string[];
}

/**
 * The spec `file` names in the project `root`, or why gg test cannot run only its tests: it
 * is not a spec file of the project, under `specs/`, or no suite is named to run it with.
 */
export function specOf(root: string, file: string, only: Suite[]): { spec: Spec } | { failure: string } {
  if (only.length === 0) {
    return { failure: `--spec runs only that spec's tests of a test type: give it with ${SUITES.map((suite) => `--${SUITE_FLAGS[suite]}`).join(", ")}` };
  }
  const path = relative(root, join(root, file));
  const under = path.startsWith("specs/") ? path.slice("specs/".length) : "";
  if (!under.endsWith(".md") || !existsSync(join(root, path)) || !statSync(join(root, path)).isFile()) {
    return { failure: `${file} is not a spec file of the project: name one under specs/, e.g. specs/specs.md` };
  }
  const parts = under.slice(0, -".md".length).split("/");
  const folders = [...new Set([...parts].reverse())];
  return { spec: { file: path, name: parts.join("-"), feature: `tests/bdd/features/${parts.join("/")}.feature`, folders } };
}

/** Folders the unit tests of a project are never in: what git, packages and builds leave. */
const NOT_TESTS = new Set([".git", "node_modules", "result", "tmp", "coverage", ".direnv"]);

/** The unit test files of the project in `root`, under `under`, relative to `root`. */
function unitTestFiles(root: string, under = ""): string[] {
  return readdirSync(join(root, under), { withFileTypes: true }).flatMap((entry) => {
    const path = under === "" ? entry.name : `${under}/${entry.name}`;
    if (entry.isDirectory()) {
      return NOT_TESTS.has(entry.name) || path === "tests/bdd" ? [] : unitTestFiles(root, path);
    }
    return /[._](test|spec)\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
  });
}

/**
 * The unit tests of `spec`: those in the closest folder named after it or one of its parent
 * directories, as src is grouped by feature, or a test file named after it. None when no
 * folder is.
 */
export function specUnitTests(root: string, spec: Spec): string[] {
  const files = unitTestFiles(root);
  for (const folder of spec.folders) {
    const found = files.filter((file) => {
      const parts = file.split("/");
      const stem = (parts.pop() ?? "").split(".")[0];
      return stem === folder || parts.includes(folder);
    });
    if (found.length > 0) {
      return found;
    }
  }
  return [];
}

/**
 * The bun config the unit tests of one spec run with: the project's, without its coverage,
 * which only the whole suite can reach.
 */
function configWithoutCoverage(root: string, temp: Temp): string {
  const file = join(root, "bunfig.toml");
  const config = existsSync(file) ? readFileSync(file, "utf8") : "";
  const written = join(temp.dir, "bunfig.toml");
  writeFileSync(written, config.split("\n").filter((line) => !/^\s*coverage/.test(line)).join("\n"));
  return written;
}

/**
 * The cucumber config the bdd of one spec runs with: the project's `cucumber.json`, its
 * default profile running only the feature `feature`, as cucumber adds the features named on
 * its command line to those of its config. Its path is relative to the project.
 */
function configOfFeature(root: string, feature: string, temp: Temp): string {
  const file = join(root, "cucumber.json");
  const config = (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}) as { default?: Record<string, unknown> };
  const written = join(temp.dir, "cucumber.json");
  writeFileSync(written, JSON.stringify({ ...config, default: { ...config.default, paths: [feature] } }));
  // Cucumber reads its config file from a path relative to the project.
  return relative(root, written);
}

/** How a suite ended: how many of its tests passed and failed, and what failed. */
export interface Result {
  suite: Suite;
  passed: number;
  failed: number;
  failures: string[];
  /** The tests that ran that are marked stubbed: their result depends on how a stubbed endpoint would really behave. */
  stubbed?: string[];
  /** What gg test shows under the suite's end of each test that failed: its name, then why it failed. spec: cli-test-test-1.1 */
  details?: string[][];
}

/** The tag of a bdd scenario marked stubbed. spec: cli-test-test-1.5 */
export const STUBBED_TAG = "@stubbed";
/** The warning gg test shows above the marked tests that ran. spec: cli-test-test-1.6 */
export const STUBBED_WARNING = "Warning: stubbed, may not be representative of the real endpoint.";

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

/** What says a line of `bun test`'s output is of a test's code, as it shows where an error was thrown, or names a test file. */
const NOT_MESSAGE = [/^\s*\d+ \| /, /^\s*\^\s*$/, /^\S.*\.(test|spec)\.[cm]?[jt]sx?:$/];

/**
 * The error message a unit test failed with, from what `bun test` wrote of it before its
 * `(fail)` line: the error it shows after the code it was thrown in, before its stack, each
 * line of it that is not blank. spec: cli-test-test-1.1
 */
export function unitError(before: string[]): string[] {
  const frame = before.findLastIndex((line) => NOT_MESSAGE.some((pattern) => pattern.test(line)));
  const after = before.slice(frame + 1);
  const start = Math.max(0, after.findIndex((line) => /^(?:error|\w*Error)(?::|$)/.test(line)));
  const message = after.slice(start);
  const stack = message.findIndex((line) => /^\s+at /.test(line));
  const lines = (stack < 0 ? message : message.slice(0, stack)).map((line) => line.replace(/^error: /, "").trimEnd()).filter((line) => line.trim() !== "");
  return lines.length === 0 ? ["it failed with no error message"] : lines;
}

/**
 * The unit tests' results, from what `bun test` writes: `(fail) <name>` per failure, after
 * the error it failed with, then ` <n> pass`. spec: cli-test-test-1.1
 */
export function unitResult(ran: Ran): Result {
  const output = `${ran.stdout}\n${ran.stderr}`;
  const count = (word: string) => Number(new RegExp(`^ *(\\d+) ${word}$`, "m").exec(output)?.[1] ?? 0);
  const failures: string[] = [];
  const details: string[][] = [];
  let since: string[] = [];
  for (const line of output.split("\n")) {
    const failed = /^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/.exec(line);
    if (failed) {
      failures.push(failed[1] as string);
      details.push([failed[1] as string, ...unitError(since)]);
    }
    since = /^\((?:fail|pass|skip|todo)\) /.test(line) ? [] : [...since, line];
  }
  return { suite: "unit", passed: count("pass"), failed: count("fail"), failures, ...(details.length === 0 ? {} : { details }) };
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
export type Say = (text: string) => void;

function progress(suite: Suite, out: Write): Say {
  return (text) => out(`⏺ ${suite.padEnd(7)}${text}\n`);
}

/** Shows, under a progress line, what failed: a test's name, then each line of why it failed. */
export type Detail = (lines: string[]) => void;

/** The lines of what failed, under a progress line: the first after `⎿`, the rest under it. spec: cli-test-test-1.1 */
export function detailed(lines: string[]): string {
  return lines.map((line, at) => `${at === 0 ? "  ⎿ " : "    "}${line}\n`).join("");
}

function detailOf(out: Write): Detail {
  return (lines) => out(detailed(lines));
}

/** The scenarios of a bdd feature that have ended, as cucumber reported them: what failed in each that failed. */
interface Feature {
  uri: string;
  start: number;
  failed: boolean;
  details: string[][];
}

/** A scenario that is running: the first of its steps that did not pass, and why. */
interface Running {
  uri: string;
  name: string;
  stubbed: boolean;
  failed: boolean;
  step?: string;
  why?: string[];
  /** The step kept is one cucumber skipped. */
  skipped?: boolean;
}

/** A step of a gherkin document, by its id: its keyword and text, e.g. `Given it fails`. */
function gherkinSteps(node: unknown, steps: Map<string, string>): void {
  if (Array.isArray(node)) {
    node.forEach((each) => gherkinSteps(each, steps));
  } else if (typeof node === "object" && node !== null) {
    const { id, keyword, text } = node as { id?: unknown; keyword?: unknown; text?: unknown };
    if (typeof id === "string" && typeof keyword === "string" && typeof text === "string") {
      steps.set(id, `${keyword.trim()} ${text}`);
    }
    Object.values(node).forEach((each) => gherkinSteps(each, steps));
  }
}

/**
 * Why a step did not pass, as cucumber reports it: the message of the error it threw, before
 * its stack, each line of it that is not blank, else what its status says.
 */
export function stepError(result: { status?: string; message?: string; exception?: { message?: string } } | undefined): string[] {
  const message = result?.exception?.message ?? result?.message?.split("\n").filter((line) => !/^\s+at /.test(line)).join("\n") ?? "";
  const lines = message.split("\n").map((line) => line.trimEnd()).filter((line) => line.trim() !== "");
  return lines.length > 0 ? lines : [`the step is ${(result?.status ?? "unknown").toLowerCase()}`];
}

/**
 * Follows cucumber's messages, one json object a line, as cucumber reports them: shows how
 * many features run once the first scenario starts, and each feature once its scenarios have ended,
 * and keeps the result of each scenario. A scenario passes when every one of its steps,
 * hooks included, passed.
 */
export class BddProgress {
  readonly result: Result = { suite: "bdd", passed: 0, failed: 0, failures: [], stubbed: [] };
  private started = false;
  private readonly pickles = new Map<string, { uri: string; name: string; stubbed: boolean; steps: Map<string, string[]> }>();
  private readonly testCases = new Map<string, string>();
  /** The step each step of a test case runs, by its id: its keyword and text, or a hook. */
  private readonly testSteps = new Map<string, string>();
  /** The steps of the gherkin documents, by their id. */
  private readonly gherkin = new Map<string, string>();
  private readonly running = new Map<string, Running>();
  private feature: Feature | undefined;

  constructor(
    private readonly say: Say,
    private readonly now: Clock,
    private readonly detail: Detail = () => {},
  ) {}

  /** Takes in a line of cucumber's messages. */
  message(line: string): void {
    let message: Record<string, Record<string, unknown>>;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const { gherkinDocument, pickle, testCase, testCaseStarted, testStepFinished, testCaseFinished, testRunFinished } = message;
    if (gherkinDocument) {
      gherkinSteps(gherkinDocument, this.gherkin);
    } else if (pickle) {
      const tags = (pickle.tags as { name?: string }[] | undefined) ?? [];
      const stubbed = tags.some((tag) => tag.name === STUBBED_TAG);
      const steps = new Map(((pickle.steps as { id: string; astNodeIds?: string[] }[] | undefined) ?? []).map((step) => [step.id, step.astNodeIds ?? []]));
      this.pickles.set(pickle.id as string, { uri: pickle.uri as string, name: pickle.name as string, stubbed, steps });
    } else if (testCase) {
      this.testCases.set(testCase.id as string, testCase.pickleId as string);
      const steps = this.pickles.get(testCase.pickleId as string)?.steps;
      for (const step of (testCase.testSteps as { id: string; pickleStepId?: string }[] | undefined) ?? []) {
        const nodes = step.pickleStepId === undefined ? undefined : steps?.get(step.pickleStepId);
        const text = nodes?.map((node) => this.gherkin.get(node)).find((found) => found !== undefined);
        this.testSteps.set(step.id, text ?? (step.pickleStepId === undefined ? "a hook" : "a step"));
      }
    } else if (testCaseStarted) {
      this.start();
      const scenario = this.pickles.get(this.testCases.get(testCaseStarted.testCaseId as string) ?? "") ?? { uri: "", name: "", stubbed: false };
      if (this.feature?.uri !== scenario.uri) {
        this.endFeature();
        this.feature = { uri: scenario.uri, start: this.now(), failed: false, details: [] };
      }
      this.running.set(testCaseStarted.id as string, { uri: scenario.uri, name: scenario.name, stubbed: scenario.stubbed, failed: false });
    } else if (testStepFinished) {
      const scenario = this.running.get(testStepFinished.testCaseStartedId as string);
      const result = testStepFinished.testStepResult as Parameters<typeof stepError>[0];
      const status = result?.status;
      if (scenario && status !== "PASSED") {
        scenario.failed = true;
        // The step that failed, not those skipped after it, unless every one was skipped.
        if (scenario.step === undefined || (scenario.skipped === true && status !== "SKIPPED")) {
          scenario.step = this.testSteps.get(testStepFinished.testStepId as string) ?? "a step";
          scenario.why = stepError(result);
          scenario.skipped = status === "SKIPPED";
        }
      }
    } else if (testCaseFinished) {
      this.endScenario(testCaseFinished);
    } else if (testRunFinished) {
      this.end();
    }
  }

  /**
   * Shows how many features run, once: those with a scenario to run, which cucumber names
   * as test cases once its run starts, not those its config filters out.
   */
  private start(): void {
    if (!this.started) {
      this.started = true;
      const running = [...this.testCases.values()].map((pickleId) => this.pickles.get(pickleId)?.uri);
      this.say(`running ${new Set(running).size} features`);
    }
  }

  private endScenario(finished: Record<string, unknown>): void {
    const id = finished.testCaseStartedId as string;
    const scenario = this.running.get(id);
    this.running.delete(id);
    if (!scenario || finished.willBeRetried === true) {
      return;
    }
    if (scenario.stubbed) {
      this.result.stubbed?.push(`${scenario.uri}: ${scenario.name}`);
    }
    if (scenario.failed) {
      this.result.failed++;
      this.result.failures.push(`${scenario.uri}: ${scenario.name}`);
      if (this.feature) {
        this.feature.failed = true;
        this.feature.details.push([scenario.name, scenario.step ?? "a step", ...(scenario.why ?? [])]);
      }
    } else {
      this.result.passed++;
    }
  }

  private endFeature(): void {
    if (this.feature) {
      this.say(`${this.feature.uri} ${this.feature.failed ? "failed" : "passed"} (${seconds(this.now, this.feature.start)})`);
      this.feature.details.forEach(this.detail);
      this.feature = undefined;
    }
  }

  /** Ends the run: shows the feature still running, and how many features ran if that was never shown. */
  end(): void {
    this.start();
    this.endFeature();
  }
}

/** Runs cucumber, the bdd runner compiled into gg, following the messages it reports, as it reports them, from the file it writes them to. */
async function runBdds(root: string, run: Run, say: Say, detail: Detail, now: Clock, temp: Temp, spec?: Spec): Promise<Result> {
  if (spec !== undefined && !existsSync(join(root, spec.feature))) {
    say("running 0 features");
    return { suite: "bdd", passed: 0, failed: 0, failures: [`${spec.feature} does not exist: ${spec.file} has no bdd`] };
  }
  const report = join(temp.dir, "cucumber.ndjson");
  const args = ["--format", `message:${report}`, ...(spec === undefined ? [] : ["--config", configOfFeature(root, spec.feature, temp)])];
  const followed = new BddProgress(say, now, detail);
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
  const ran = await run("cucumber", args, root, undefined, temp.env);
  clearInterval(timer);
  poll();
  feed("\n");
  followed.end();
  return ended(followed.result, ran, "cucumber", args);
}

/**
 * Runs a suite of the project in `root`, as the project's stack runs it, showing its progress.
 * The evals are those of the specs' evals sections, each a prompt to the eval agent of
 * `grader`, which grades them; an eval harness of the project's own is never run. spec: cli-test-test-1.13
 */
async function runSuite(suite: Suite, root: string, run: Run, say: Say, detail: Detail, now: Clock, temp: Temp, spec?: Spec, grader?: Grader): Promise<Result> {
  if (suite === "unit") {
    say("running");
    let args = ["test"];
    if (spec !== undefined) {
      const files = specUnitTests(root, spec);
      if (files.length === 0) {
        return { suite, passed: 0, failed: 0, failures: [] };
      }
      args = [`--config=${configWithoutCoverage(root, temp)}`, "test", ...files.map((file) => `./${file}`)];
    }
    const ran = await run("bun", args, root, undefined, temp.env);
    return ended(unitResult(ran), ran, "bun", args);
  }
  if (suite === "bdd") {
    return runBdds(root, run, say, detail, now, temp, spec);
  }
  const configured = readConfig(root);
  if (configured.failure !== undefined) {
    say("running 0 evals");
    return { suite, passed: 0, failed: 0, failures: [configured.failure] };
  }
  const runner = { say, detail, now, since: (start: number) => seconds(now, start), env: temp.env };
  return runGraded(root, configured.config, runner, grader, spec?.file);
}

/** How long gg test waits for the programs a suite started to stop writing temporary files, in milliseconds. */
const REMOVE_MS = 60_000;

/**
 * Makes the folder `dir` and every folder under it writable by its owner, so what the tests
 * left in it can be deleted even when they made it read-only. Symbolic links are not
 * followed, so nothing outside `dir` changes; what has gone meanwhile is skipped.
 * spec: cli-test-test-1.8
 */
export function writable(dir: string): void {
  try {
    if (!lstatSync(dir).isDirectory()) {
      return;
    }
    chmodSync(dir, 0o700);
    for (const entry of readdirSync(dir)) {
      writable(join(dir, entry));
    }
  } catch {
    // Gone, or not ours to change: rmSync reports what it then cannot delete.
  }
}

/**
 * Deletes the folder `dir` and all it holds, read-only files and folders included.
 * spec: cli-test-test-1.2, cli-test-test-1.8
 */
export function deleteTree(dir: string): void {
  writable(dir);
  rmSync(dir, { recursive: true, force: true });
}

/**
 * Deletes the directory `dir` of the temporary files: a program a suite started may still
 * be writing its last files, so removal is tried again until it ends, for up to `wait`
 * milliseconds. What cannot be removed by then is left, rather than failing the run.
 * spec: cli-test-test-1.2, cli-test-test-1.8
 */
export async function remove(dir: string, wait = REMOVE_MS, del: (dir: string) => void = deleteTree): Promise<boolean> {
  for (const deadline = Date.now() + wait; ; ) {
    try {
      del(dir);
      return true;
    } catch {
      if (Date.now() >= deadline) {
        return false;
      }
      await Bun.sleep(100);
    }
  }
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
 * failed in each suite that failed, a warning listing the marked tests that ran, which may
 * not be representative of the real endpoints they stub, then a summary.
 * spec: cli-test-test-1.1, cli-test-test-1.6
 */
export function report(results: Result[]): string {
  const rows = results.map((result) => [result.suite, passed(result) ? "passed" : "failed", `${result.passed}`, `${result.failed}`]);
  const table = columns([["suite", "result", "passed", "failed"], ...rows]);
  const sections = results
    .filter((result) => result.failures.length > 0)
    .map((result) => `  # ${result.suite}\n${result.failures.map((failure) => `  - ${failure}\n`).join("")}\n`);
  const marked = results.filter((result) => (result.stubbed ?? []).length > 0);
  const warning =
    marked.length === 0
      ? ""
      : `${STUBBED_WARNING}\n\n${marked.map((result) => `  # ${result.suite}\n${(result.stubbed ?? []).map((test) => `  - ${test}\n`).join("")}\n`).join("")}`;
  const suites = results.filter(passed).length;
  const sum = (count: (result: Result) => number) => results.reduce((total, result) => total + count(result), 0);
  const outcome = suites === results.length ? "success" : "failure";
  const summary = `Test: ${outcome}. ${suites} of ${results.length} suites passed, ${sum((r) => r.passed)} tests passed, ${sum((r) => r.failed)} failed.\n`;
  return `\n${table}\n${sections.join("")}${warning}${summary}`;
}

/**
 * Runs the suites `only` names, or every suite when it names none, of the project in
 * `root`, streaming their progress, then shows their results; given `spec`, each runs only
 * the tests of that spec. `grader` runs the evals, as prompts to its agent, and grades them. The
 * temporary files the suites create are deleted once they complete. Returns the exit code:
 * failure unless every suite passed.
 */
export async function test(run: Run, root: string, only: Suite[], out: Write, now: Clock = Date.now, spec?: Spec, grader?: Grader): Promise<number> {
  const results: Result[] = [];
  out("\n");
  const temp = tempOf();
  try {
    for (const suite of SUITES.filter((suite) => only.length === 0 || only.includes(suite))) {
      const say = progress(suite, out);
      const detail = detailOf(out);
      const start = now();
      const result = await runSuite(suite, root, run, say, detail, now, temp, spec, grader);
      say(`${(passed(result) ? "passed" : "failed").padEnd(8)}${result.passed} passed, ${result.failed} failed (${seconds(now, start)})`);
      (result.details ?? []).forEach(detail);
      results.push(result);
    }
  } finally {
    await remove(temp.dir);
  }
  out(report(results));
  return results.every(passed) ? EXIT_OK : EXIT_FAILURE;
}
