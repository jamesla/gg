// The evals of gg: the items of the specs' `evals` sections, run with the built gg binary.
// `gg test --evals` runs the harness and reads the table of results it ends with.

import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";

import { numberOf } from "../plan/fixes.ts";

/** The project the evals are of. */
const PROJECT = join(import.meta.dirname, "../..");
/** The gg binary `make build` builds: the evals run it, and nothing in its place. */
const GG = join(PROJECT, "result/bin/gg");
/** How many times the runthrough runs `gg plan --fix` before giving up on clearing its issues. */
const PLAN_RUNS = 5;

/** The specs of the hello world app the runthrough writes to the scaffolded file. */
const HELLO_WORLD = `# my-new-feature

prints hello world

## 1. requirements
- 1.1 running the app prints "hello world"

## 2. evals
- 2.1 checks that running the app prints "hello world"
`;

/**
 * The harness's environment, as it is now, as if it ran outside herdr: the gg the evals run does not
 * report its status on the terminal the harness runs in.
 */
function outsideHerdr(): NodeJS.ProcessEnv {
  return { ...process.env, HERDR_ENV: "", HC_TERMINAL_ID: "" };
}

interface Finished {
  stdout: string;
  stderr: string;
  code: number | null;
}

/**
 * Runs a command in `cwd` with `input` on its stdin, echoing its output to stderr as it
 * comes, so that a long run shows its progress. The environment is the harness's own, by
 * default outside herdr: the model gg talks to is the real one.
 */
function run(command: string, args: string[], cwd: string, input = "", env = outsideHerdr(), quiet = false): Promise<Finished> {
  if (!quiet) {
    console.error(`$ ${[command, ...args].join(" ")}`);
  }
  const child = spawn(command, args, { cwd, env });
  const result = { stdout: "", stderr: "", code: null as number | null };
  const echo = (chunk: Buffer) => quiet || process.stderr.write(chunk);
  child.stdout.on("data", (chunk) => {
    result.stdout += chunk;
    echo(chunk);
  });
  child.stderr.on("data", (chunk) => {
    result.stderr += chunk;
    echo(chunk);
  });
  child.stdin.on("error", () => {});
  child.stdin.end(input);
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve({ ...result, code }));
  });
}

/** Runs the gg binary `bin`, with `env`, and fails unless it exits with `code`. */
async function gg(args: string[], cwd: string, input = "", bin = GG, code = 0, env = outsideHerdr()): Promise<Finished> {
  const finished = await run(bin, args, cwd, input, env);
  if (finished.code !== code) {
    throw new Error(`gg ${args.join(" ")} exited with ${finished.code}`);
  }
  return finished;
}

/** The template of a spec, e.g. the output `gg apply` shows, as the spec holds it now. */
function template(path: string): string {
  return readFileSync(join(PROJECT, path), "utf8");
}

/** A pattern of a template's text, where each `<placeholder>` stands for some text. */
function pattern(text: string, placeholders: Record<string, string>): string {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return escaped.replace(/<[^<>\n]+>/g, (placeholder) => placeholders[placeholder] ?? "");
}

/**
 * The progress overviews of specs/cli/apply/output.tpl, as a pattern: the lines from the empty
 * line before its overview, e.g. `>> making good progress ...`, to the empty line after it,
 * the overview standing for any line starting as the template's does.
 */
function overviewPattern(): RegExp {
  const lines = template("specs/cli/apply/output.tpl").split("\n");
  const at = lines.findIndex((line) => line.startsWith(">> "));
  const start = lines.lastIndexOf("", at);
  const heading = lines.slice(start + 1, at).map((line) => `${pattern(line, {})}\\n`).join("");
  if (at < 0 || start < 0 || heading === "") {
    throw new Error("specs/cli/apply/output.tpl shows no progress overview");
  }
  // The empty line after it goes with it before a point; before the blockers or the summary, it is theirs.
  const point = pattern((lines[0] ?? "").split(" ")[0] ?? "", {});
  return new RegExp(`(?:^|\\n)${heading}>> \\S.*\\n(?:\\n(?=${point} ))?`, "g");
}

/** The output of `gg apply` without the progress overviews it shows as the template does. */
function withoutOverviews(stdout: string): string {
  return stdout.replace(overviewPattern(), "");
}

/**
 * Checks the output of `gg apply`, as it generates, against specs/cli/apply/output.tpl: lines
 * of progress, each starting as the template's do, then an empty line and the summary line
 * of the template, with nothing after it.
 */
export function checkApplyOutput(stdout: string): void {
  const lines = template("specs/cli/apply/output.tpl").replace(/\n+$/, "").split("\n");
  const point = (lines[0] ?? "").split(" ")[0] ?? "";
  const summary = new RegExp(`^${pattern(lines[lines.length - 1] ?? "", { "<n>": "\\d+" })}$`);
  const output = withoutOverviews(stdout).replace(/\n$/, "").split("\n");
  const last = output.pop() ?? "";
  if (!summary.test(last)) {
    throw new Error(`the last line is not the template's summary line: ${JSON.stringify(last)}`);
  }
  if (output.pop() !== "") {
    throw new Error("the summary line does not follow an empty line");
  }
  const other = output.filter((line) => !line.startsWith(`${point} `));
  if (output.length === 0 || other.length > 0) {
    throw new Error(`the output holds lines that are not progress lines: ${JSON.stringify(other)}`);
  }
}

/**
 * Checks the output of `gg apply`, as it fails to generate, against
 * specs/cli/apply/failure-output.tpl, after the command line it starts with: lines of progress,
 * each starting as the template's do, then the blockers, each after an empty line and
 * indented as the template's are, with a heading, its spec items in the template's columns
 * and the lines the template ends a blocker with, then an empty line and the template's
 * summary line, with nothing after it.
 */
export function checkApplyFailureOutput(given: string): void {
  const stdout = withoutOverviews(given);
  const text = template("specs/cli/apply/failure-output.tpl").replace(/^\$ .*\n\n/, "").replace(/\n+$/, "");
  const lines = text.split("\n");
  const point = pattern(`${(lines[0] ?? "").split(" ")[0] ?? ""} `, {});
  // The template's summary line, its counts standing for any counts.
  const summary = pattern(lines[lines.length - 1] ?? "", { "<n>": "\\d+" }).replace(/\d+/g, "\\d+");
  // The lines a blocker of the template ends with, e.g. `  why: ...`, as their labels.
  const labels = [...new Set(lines.flatMap((line) => /^ {2}([a-z]+): /.exec(line)?.[1] ?? []))];
  const heading = " {2}# \\S.*\\n";
  const item = " {2}\\S+:\\d+ {2,}\\d+(?:\\.\\d+)* {2,}\\S.*\\n";
  const ends = labels.map((label) => ` {2}${label}: \\S.*\\n`).join("");
  const blocker = `\\n${heading}(?:${item})+${ends}`;
  const matched = new RegExp(`^(?:${point}.+\\n)+(?:${blocker})+\\n${summary}\\n$`).test(stdout);
  if (!matched || labels.length === 0) {
    throw new Error(`the output does not match the failure template: ${JSON.stringify(stdout)}`);
  }
  // The spec items of all the blockers are in columns: their numbers start at one column.
  const columns = new Set(stdout.split("\n").flatMap((line) => (/^ {2}\S+:\d+ +(?=\d)/.exec(line)?.[0].length ?? [])));
  if (columns.size !== 1) {
    throw new Error(`the spec items of the blockers are not in columns: ${JSON.stringify(stdout)}`);
  }
}

/**
 * Checks the output of `gg test` against specs/cli/test/output.tpl: the template, after
 * the command line it starts with, with its placeholders filled in, its durations in
 * seconds and its columns as wide as their cells.
 */
export function checkTestOutput(stdout: string): void {
  const text = template("specs/cli/test/output.tpl").replace(/^\$ .*\n/, "");
  const filled = pattern(text, { "<n>": "\\d+", "<scenario name>": ".+", "<eval description>": ".+" });
  const durations = filled.replaceAll("\\(\\d+s\\)", "\\(\\d+(?:\\.\\d+)?s\\)");
  const columns = durations.replace(/(\S) {2,}(?=\S)/g, "$1 {2,}");
  if (!new RegExp(`^${columns}$`).test(stdout)) {
    throw new Error(`the output does not match the template: ${JSON.stringify(stdout)}`);
  }
}

/**
 * A project whose suites run as the template of `gg test` shows: its unit tests pass,
 * its bdds of plan pass, a scenario of those of lint and of state fails, its eval 1.1
 * passes and 2.1 fails. Its suites run from the packages of this project, its bdds in
 * the order the template shows them.
 */
function failingProject(): string {
  const root = mkdtempSync(join(tmpdir(), "gg-evals-"));
  const features = ["plan", "lint", "state"].map((name) => `tests/bdd/features/gg/${name}.feature`);
  const files: Record<string, string> = {
    "cucumber.json": JSON.stringify({ default: { paths: features, import: ["tests/bdd/main.ts"], strict: true } }),
    "tests/bdd/main.ts": 'import { Given } from "@cucumber/cucumber";\nGiven("it passes", () => {});\nGiven("it fails", () => {\n  throw new Error("it fails");\n});\n',
    "tests/bdd/features/gg/plan.feature": "Feature: plan\n\n  Scenario: plans a spec\n    Given it passes\n",
    "tests/bdd/features/gg/lint.feature": "Feature: lint\n\n  Scenario: lints a spec\n    Given it fails\n\n  Scenario: lints nothing\n    Given it passes\n",
    "tests/bdd/features/gg/state.feature": "Feature: state\n\n  Scenario: shows the state\n    Given it fails\n",
    "tests/unit/a.test.ts": 'import { expect, test } from "bun:test";\n\ntest("adds", () => expect(1 + 1).toBe(2));\n',
    ".gg.yaml": EMPTY_CONFIG,
    "src/test/evals.ts": 'console.log("1..2\\nEVAL  RESULT  DESCRIPTION\\n1.1   passed  verifies the table\\n2.1   failed  verifies the output");\nprocess.exit(1);\n',
  };
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  symlinkSync(join(PROJECT, "node_modules"), join(root, "node_modules"));
  return root;
}

/** A new directory, made with `mktemp -d`, as a user makes one for a new app. */
async function mktemp(): Promise<string> {
  const created = await run("mktemp", ["-d"], PROJECT);
  const dir = created.stdout.trim();
  if (created.code !== 0 || !existsSync(dir)) {
    throw new Error("mktemp -d did not create a directory");
  }
  return dir;
}

/** The config of a gg project the evals make by hand, without `gg init`: it configures nothing. */
const EMPTY_CONFIG = "# a gg project of the evals\n";

/** A new gg project, in a directory made with `mktemp -d`, whose .gg.yaml configures nothing. */
async function project(): Promise<string> {
  const dir = await mktemp();
  writeFileSync(join(dir, ".gg.yaml"), EMPTY_CONFIG);
  return dir;
}

/** A new app, made with `mktemp`, initialised and with the hello world feature scaffolded and specified. */
async function helloWorldApp(bin: string): Promise<string> {
  const dir = await mktemp();
  await gg(["init"], dir, "", bin);
  await gg(["scaffold", "feature", "my-new-feature"], dir, "", bin);
  writeFileSync(join(dir, "specs/my-new-feature/my-new-feature.md"), HELLO_WORLD);
  return dir;
}

/**
 * The output of `gg apply` as it generates, as the runthrough of the hello world app ends
 * with: the specs are planned first, until they pass, so that gg apply only generates.
 */
async function runthrough(bin: string): Promise<string> {
  const dir = await helloWorldApp(bin);
  await planUntilClean(bin, dir);
  return (await gg(["apply"], dir, "", bin)).stdout;
}

/** Initialises a new app in a directory made with mktemp, and checks its specs are created. */
async function initialised(bin: string): Promise<void> {
  const dir = await mktemp();
  await gg(["init"], dir, "", bin);
  const specs = join(dir, "specs/specs.md");
  if (!existsSync(specs) || readFileSync(specs, "utf8") !== template("specs/cli/init/specs.md.tpl")) {
    throw new Error("gg init did not create ./specs/specs.md from its template");
  }
}

/** Initialises a new app in a directory made with mktemp, and checks its config, .gg.yaml, is created. */
async function initialisedConfig(bin: string): Promise<void> {
  const dir = await mktemp();
  await gg(["init"], dir, "", bin);
  const file = join(dir, ".gg.yaml");
  if (!existsSync(file) || !/^model: \S+\/\S+$/m.test(readFileSync(file, "utf8"))) {
    throw new Error("gg init did not create the config .gg.yaml");
  }
}

/** Scaffolds the hello-world feature in a new app, and checks its document is created. */
async function scaffolded(bin: string): Promise<void> {
  const dir = await project();
  await gg(["scaffold", "feature", "hello-world"], dir, "", bin);
  const document = join(dir, "specs/hello-world/hello-world.md");
  const expected = template("specs/cli/scaffold/feature/feature.tpl").replaceAll("<arg>", "hello-world");
  if (!existsSync(document) || readFileSync(document, "utf8") !== expected) {
    throw new Error("gg scaffold feature hello-world did not create ./specs/hello-world/hello-world.md from its template");
  }
}

/** The spec of the app the evals of `gg state` manage the state of. */
const STATE_SPEC = "# a\n- 1.1 one\n- 1.2 two\n- 1.3 three\n";

/** A new app, made with mktemp, whose specs hold the items of STATE_SPEC. */
async function stateApp(): Promise<string> {
  const dir = await project();
  mkdirSync(join(dir, "specs"));
  writeFileSync(join(dir, "specs/a.md"), STATE_SPEC);
  return dir;
}

/** The items the lockfile of the app in `dir` holds, as `<spec file>:<number>`: none when there is no lockfile. */
function lockedItems(dir: string): string[] {
  const file = join(dir, "specs.lock");
  if (!existsSync(file)) {
    return [];
  }
  const { specs } = JSON.parse(readFileSync(file, "utf8")) as { specs: { specFile: string; specNumber: string }[] };
  return specs.map((spec) => `${spec.specFile}:${spec.specNumber}`);
}

/** Fails unless the lockfile of the app in `dir` holds `expected`, and nothing else. */
function checkLocked(dir: string, expected: string[], what: string): void {
  const locked = lockedItems(dir);
  if (JSON.stringify(locked) !== JSON.stringify(expected)) {
    throw new Error(`${what}: the lockfile holds ${JSON.stringify(locked)}, not ${JSON.stringify(expected)}`);
  }
}

/** Adds a spec to the lockfile with `gg state add`, and checks the lockfile holds it. */
async function addedToLock(bin: string): Promise<void> {
  const dir = await stateApp();
  await gg(["state", "add", "specs/a.md", "1.1"], dir, "", bin);
  checkLocked(dir, ["specs/a.md:1.1"], "gg state add specs/a.md 1.1");
}

/** A spec that repeats the number 1.1, once under each of its headings. */
const REPEATED_SPEC = "# stack\n- 1.1 typescript\n# coding\n- 1.1 tests\n";

/** A new app, made with mktemp, whose specs hold the items of REPEATED_SPEC. */
async function repeatedApp(): Promise<string> {
  const dir = await project();
  mkdirSync(join(dir, "specs"));
  writeFileSync(join(dir, "specs/a.md"), REPEATED_SPEC);
  return dir;
}

/** The items the lockfile of the app in `dir` holds, as `<spec file>:<path>:<number>`. */
function lockedPaths(dir: string): string[] {
  const file = join(dir, "specs.lock");
  if (!existsSync(file)) {
    return [];
  }
  const { specs } = JSON.parse(readFileSync(file, "utf8")) as { specs: { specFile: string; specPath?: string; specNumber: string }[] };
  return specs.map((spec) => `${spec.specFile}:${spec.specPath ?? ""}:${spec.specNumber}`);
}

/** Fails unless the lockfile of the app in `dir` holds `expected`, by path, and nothing else. */
function checkLockedPaths(dir: string, expected: string[], what: string): void {
  const locked = lockedPaths(dir);
  if (JSON.stringify(locked) !== JSON.stringify(expected)) {
    throw new Error(`${what}: the lockfile holds ${JSON.stringify(locked)}, not ${JSON.stringify(expected)}`);
  }
}

/** Adds one item of a repeated number with `gg state add --path`, and checks the other is left unlocked. */
async function addedByPath(bin: string): Promise<void> {
  const dir = await repeatedApp();
  await gg(["state", "add", "specs/a.md", "1.1", "--path", "coding"], dir, "", bin);
  checkLockedPaths(dir, ["specs/a.md:coding:1.1"], "gg state add specs/a.md 1.1 --path coding");
}

/** Removes one item of a repeated number with `gg state rm --path`, and checks the other is left locked. */
async function removedByPath(bin: string): Promise<void> {
  const dir = await repeatedApp();
  await gg(["state", "add", "specs/a.md", "1.1", "--path", "stack"], dir, "", bin);
  await gg(["state", "add", "specs/a.md", "1.1", "--path", "coding"], dir, "", bin);
  await gg(["state", "rm", "specs/a.md", "1.1", "--path", "coding"], dir, "", bin);
  checkLockedPaths(dir, ["specs/a.md:stack:1.1"], "gg state rm specs/a.md 1.1 --path coding");
}

/**
 * Runs `gg state <command>` on a repeated number without `--path`, with both items locked
 * when `locked`, and checks it fails, saying the number is ambiguous, and leaves the
 * lockfile as it was.
 */
async function refusedWithoutPath(bin: string, command: "add" | "rm", locked: boolean): Promise<void> {
  const dir = await repeatedApp();
  if (locked) {
    await gg(["state", "add", "specs/a.md", "1.1", "--path", "stack"], dir, "", bin);
    await gg(["state", "add", "specs/a.md", "1.1", "--path", "coding"], dir, "", bin);
  }
  const before = lockedPaths(dir);
  const { stderr } = await gg(["state", command, "specs/a.md", "1.1"], dir, "", bin, 1);
  if (!stderr.includes("specs/a.md 1.1 is ambiguous")) {
    throw new Error(`gg state ${command} specs/a.md 1.1 did not say the number is ambiguous: ${JSON.stringify(stderr)}`);
  }
  checkLockedPaths(dir, before, `gg state ${command} specs/a.md 1.1`);
}

/** Removes a spec from the lockfile with `gg state rm`, and checks the lockfile holds only the others. */
async function removedFromLock(bin: string): Promise<void> {
  const dir = await stateApp();
  await gg(["state", "add", "specs/a.md", "1.2"], dir, "", bin);
  await gg(["state", "add", "specs/a.md", "1.1"], dir, "", bin);
  await gg(["state", "rm", "specs/a.md", "1.1"], dir, "", bin);
  checkLocked(dir, ["specs/a.md:1.2"], "gg state rm specs/a.md 1.1");
}

/**
 * Lists the state of the specs of an app with an item of each state: 1.1 modified since
 * it was locked, 1.2 added and 1.3 unchanged. Checks the list is as specs/cli/state/ls/output.tpl
 * shows it: the added and modified items and, with `all`, the unchanged ones after them.
 */
async function listed(bin: string, all: boolean): Promise<void> {
  const dir = await stateApp();
  await gg(["state", "add", "specs/a.md", "1.1"], dir, "", bin);
  await gg(["state", "add", "specs/a.md", "1.3"], dir, "", bin);
  writeFileSync(join(dir, "specs/a.md"), STATE_SPEC.replace("1.1 one", "1.1 uno"));
  const { stdout } = all ? await gg(["state", "ls", "--all"], dir, "", bin) : await gg(["state", "ls"], dir, "", bin);
  const unchanged = all ? "specs/a.md:1.3  unchanged\n\n" : "";
  const expected = `\nspecs/a.md:1.1  modified\nspecs/a.md:1.2  added\n\n${unchanged}1 modified, 1 added, 1 unchanged\n`;
  if (stdout !== expected) {
    throw new Error(`gg state ls${all ? " --all" : ""} listed ${JSON.stringify(stdout)}, not ${JSON.stringify(expected)}`);
  }
}

/** The hello world app each gg binary applied, once: the evals of the app it generated share it. */
const appliedApps = new Map<string, Promise<string>>();

/** Scaffolds a new app with mktemp, adds the hello world feature, and runs `gg apply`, accepting every fix. Returns the app's directory. */
function applyApp(bin: string): Promise<string> {
  const app = (async () => {
    const dir = await helloWorldApp(bin);
    await gg(["apply"], dir, "y".repeat(100), bin);
    return dir;
  })();
  appliedApps.set(bin, app);
  // A failed apply is tried again by the next eval that needs it.
  app.catch(() => appliedApps.delete(bin));
  return app;
}

/** The app the hello world runthrough of 2.1 generated with `bin`, applied now if it has not been yet. */
function appliedApp(bin: string): Promise<string> {
  return appliedApps.get(bin) ?? applyApp(bin);
}

/** Scaffolds a new app with mktemp, adds the hello world feature, and runs `gg apply`, accepting every fix. */
async function applied(bin: string): Promise<void> {
  await applyApp(bin);
}

/** Runs a target of the make of the app in `dir`, in its nix development shell when it has a flake. */
function make(dir: string, target: string): Promise<Finished> {
  return existsSync(join(dir, "flake.nix")) ? run("nix", ["develop", "-c", "make", target], dir) : run("make", [target], dir);
}

/** A report of a coverage of 100%, as test runners print it. */
const FULL_COVERAGE = /(^|[^\d.])100(\.0+)?\s*%/m;

/**
 * Runs the unit tests of the app the hello world runthrough (2.1) generated, with its test
 * command, `make test`, and checks they pass and report a coverage of 100%.
 */
async function fullCoverage(bin: string): Promise<void> {
  const dir = await appliedApp(bin);
  const tested = await make(dir, "test");
  if (tested.code !== 0) {
    throw new Error(`the unit tests of the app gg apply generated fail: make test exited with ${tested.code}`);
  }
  const output = `${tested.stdout}\n${tested.stderr}`;
  const reports = output.split("\n").filter((line) => /coverage|%/i.test(line));
  if (!FULL_COVERAGE.test(output) || reports.some((line) => /\b(?:[0-9]|[1-9][0-9])(\.\d+)?\s*%/.test(line) && !FULL_COVERAGE.test(line))) {
    throw new Error(`the unit tests of the app gg apply generated do not report 100% coverage: ${JSON.stringify(reports.join("\n"))}`);
  }
}

/** What reads the environment, in the languages an app may be written in. */
const READS_ENV = /\bstd::env::var|\benv::var|\bprocess\.env\b|\bBun\.env\b|\bos\.Getenv|\bos\.LookupEnv|\bos\.environ|\bos\.getenv|\bSystem\.getenv|\bENV\[|\bgetenv\(/;

/** The executables the build of the app in `dir` put in its `result/bin`. */
function builtBinaries(dir: string): string[] {
  const bin = join(dir, "result/bin");
  return existsSync(bin) ? readdirSync(bin).map((name) => join(bin, name)) : [];
}

/**
 * Checks the app the hello world runthrough (2.1) generated reads its config from
 * environment variables, as its src does, and, built with `make build`, logs to stdout:
 * run, it prints "hello world" there.
 */
async function twelveFactorConfigAndLogs(bin: string): Promise<void> {
  const dir = await appliedApp(bin);
  const src = filesOf(dir, "src");
  if (!src.some((file) => READS_ENV.test(readFileSync(join(dir, file), "utf8")))) {
    throw new Error("the src of the app gg apply generated does not read its config from environment variables");
  }
  const built = await make(dir, "build");
  const apps = builtBinaries(dir);
  if (built.code !== 0 || apps.length === 0) {
    throw new Error(`the app gg apply generated did not build: make build exited with ${built.code}`);
  }
  // The build may install other binaries beside the app, such as its eval harness: the app is the one that greets.
  const said: string[] = [];
  for (const app of apps) {
    const ran = await run(app, [], dir);
    if (ran.stdout.includes("hello world")) {
      return;
    }
    said.push(`${basename(app)}: ${JSON.stringify(ran.stdout)}`);
  }
  throw new Error(`the app gg apply generated does not log to stdout: ${said.join(", ")}`);
}

/** The README of the hello world app before it is applied: it documents nothing yet. */
const STALE_README = "# my-app\n";

/**
 * Applies the hello world app, whose README documents nothing yet, accepting every fix,
 * and checks gg apply updated the project README.
 */
async function updatesReadme(bin: string): Promise<void> {
  const dir = await helloWorldApp(bin);
  const readme = join(dir, "README.md");
  writeFileSync(readme, STALE_README);
  await gg(["apply"], dir, "y".repeat(100), bin);
  const updated = existsSync(readme) ? readFileSync(readme, "utf8") : "";
  if (updated.trim() === "" || updated === STALE_README) {
    throw new Error("gg apply did not update the project README");
  }
}

/** The summary line `gg apply` ends with once it has generated, successfully or not. */
const GENERATE_SUMMARY = /^Generate: (?:success|failure)\. \d+ specs generated, \d+ files changed, \d+ scenarios passed, \d+ failed, \d+ iterations\.$/m;

/** The extensions of files written in a scripting language. */
const SCRIPTS = [".sh", ".bash", ".zsh", ".fish", ".py", ".rb", ".pl", ".lua", ".ps1"];

/** The files of `dir` under `under`, relative to `dir`, leaving out what git does and what builds and packages leave behind. */
function filesOf(dir: string, under = ""): string[] {
  const skipped = [".git", "node_modules", "target", "result", "coverage", "tmp", ".direnv"];
  const root = join(dir, under);
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(under, entry.name);
    if (skipped.includes(entry.name) || entry.isSymbolicLink()) {
      return [];
    }
    return entry.isDirectory() ? filesOf(dir, path) : [path];
  });
}

/**
 * Applies the hello world app, accepting every fix, and checks the code gg apply generated
 * follows the coding guidelines of specs/cli/apply/apply.md 1.10 that can be seen in the app:
 * it generated, its code lives in ./src, grouped in folders, with unit tests, it implements
 * no scripts, it does not run the claude code cli, and its README documents it.
 */
async function followsGuidelines(bin: string): Promise<void> {
  const dir = await helloWorldApp(bin);
  const { stdout } = await gg(["apply"], dir, ACCEPT, bin);
  const failures: string[] = [];
  if (!GENERATE_SUMMARY.test(stdout)) {
    failures.push("gg apply did not generate");
  }
  const src = filesOf(dir, "src");
  if (src.length === 0) {
    failures.push("the app has no code in ./src (1.10.4)");
  }
  if (!src.some((file) => file.includes("/"))) {
    failures.push("./src is not grouped in folders (1.10.11)");
  }
  const files = filesOf(dir);
  const scripts = files.filter((file) => SCRIPTS.some((ext) => file.endsWith(ext)) || readFileSync(join(dir, file)).subarray(0, 2).toString() === "#!");
  if (scripts.length > 0) {
    failures.push(`the app implements scripts (1.10.3): ${scripts.join(", ")}`);
  }
  if (!files.some((file) => /(^|\/)tests?\/|[._]test\.|_spec\./.test(file) && !file.startsWith("tests/bdd/")) && !src.some((file) => INLINE_TESTS.test(readFileSync(join(dir, file), "utf8")))) {
    failures.push("the app has no unit tests (1.10.1)");
  }
  if (src.some((file) => /\bclaude\b/.test(readFileSync(join(dir, file), "utf8")))) {
    failures.push("the app's src uses the claude code cli (1.10.10)");
  }
  const readme = join(dir, "README.md");
  if (!existsSync(readme) || readFileSync(readme, "utf8").trim() === "") {
    failures.push("the app's README does not document it (1.10.5)");
  }
  if (failures.length > 0) {
    throw new Error(failures.join("; "));
  }
}

/** Unit tests written in the code they test, as rust's `#[cfg(test)]` modules are. */
const INLINE_TESTS = /#\[cfg\(test\)\]|#\[test\]/;

/** Plans the app in `dir` with `gg plan --fix`, accepting every fix, until a run suggests none. */
async function planUntilClean(bin: string, dir: string): Promise<void> {
  for (let runs = 0; ; runs++) {
    if (runs === PLAN_RUNS) {
      throw new Error(`gg plan --fix still suggested fixes after ${PLAN_RUNS} runs`);
    }
    const planned = await gg(["plan", "--fix"], dir, ACCEPT, bin);
    if (planned.stdout.includes("No fixes suggested.")) {
      return;
    }
  }
}

/**
 * Plans the hello world app until it is clean, so that gg apply only generates, then
 * applies it and checks the generate skill left ./specs as it was, whatever it tried: no
 * spec changed, none was added and none removed.
 */
async function specsUntouched(bin: string): Promise<void> {
  const dir = await helloWorldApp(bin);
  await planUntilClean(bin, dir);
  const before = contents(dir, "specs");
  const { stdout } = await gg(["apply"], dir, "", bin);
  if (!GENERATE_SUMMARY.test(stdout)) {
    throw new Error(`gg apply did not generate: ${JSON.stringify(stdout)}`);
  }
  if (JSON.stringify(contents(dir, "specs")) !== JSON.stringify(before)) {
    throw new Error("the generate skill modified ./specs");
  }
}

/** What the mocked model says, and only that, each time it is asked: it stops without the summary line. */
const STOPPING = "I am stopping here.";

/** An event of a reply, as the anthropic messages api streams it. */
function sse(data: Record<string, unknown>): string {
  return `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** A mocked model, served as the anthropic messages api, that only ever says STOPPING. */
function stoppingModel(): Promise<{ url: string; asked: () => number; close(): void }> {
  let asked = 0;
  const usage = { input_tokens: 1, output_tokens: 1 };
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      asked++;
      const message = { id: `msg_${asked}`, type: "message", role: "assistant", content: [], model: "stopping", stop_reason: null, stop_sequence: null, usage };
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(
        sse({ type: "message_start", message }) +
          sse({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }) +
          sse({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: STOPPING } }) +
          sse({ type: "content_block_stop", index: 0 }) +
          sse({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage }) +
          sse({ type: "message_stop" }),
      );
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ url: `http://127.0.0.1:${port}`, asked: () => asked, close: () => (server.closeAllConnections(), server.close()) });
    }),
  );
}

/**
 * Applies a project, made with mktemp, whose specs have all passed plan, with an agent whose
 * model, mocked, stops without the summary line, and checks gg apply generated, showing what
 * the agent said, and exited non-zero.
 */
async function stoppedWithoutSummary(bin: string): Promise<void> {
  const dir = await project();
  mkdirSync(join(dir, "specs"));
  writeFileSync(join(dir, "specs/greet.md"), "# greet\n- 1.1 prints hello world\n");
  mkdirSync(join(dir, "tests/bdd/features"), { recursive: true });
  writeFileSync(join(dir, "tests/bdd/features/greet.feature"), "Feature: greet\n");
  await gg(["state", "add", "specs/greet.md", "1.1"], dir, "", bin);
  const model = await stoppingModel();
  const agentDir = mkdtempSync(join(tmpdir(), "gg-evals-pi-"));
  const stopping = { baseUrl: model.url, api: "anthropic-messages", apiKey: "mock", models: [{ id: "stopping" }] };
  writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { stopping } }));
  try {
    const env = { ...outsideHerdr(), PI_CODING_AGENT_DIR: agentDir, GG_MODEL: "stopping/stopping" };
    const applied = await run(bin, ["apply"], dir, "", env);
    if (applied.code === 0) {
      throw new Error("gg apply exited zero when the agent stopped without a summary");
    }
    if (model.asked() === 0 || !applied.stdout.includes(STOPPING) || GENERATE_SUMMARY.test(applied.stdout)) {
      throw new Error(`gg apply did not generate with the agent that stopped without a summary: ${JSON.stringify(applied.stdout)}`);
    }
  } finally {
    model.close();
    rmSync(agentDir, { recursive: true, force: true });
  }
}

/** A model no provider of pi has: gg names it in the error it fails with when it is configured. */
const UNKNOWN_MODEL = "gg-evals/no-such-model";

/**
 * Initialises a new app, made with mktemp, and checks its config, .gg.yaml, is there and
 * names a model, then that gg reads the model in: with no model in the environment, gg
 * generate thinks with the model of .gg.yaml, which, once it names an unknown model, gg
 * names in the error it fails with.
 */
async function configRead(bin: string): Promise<void> {
  const dir = await mktemp();
  await gg(["init"], dir, "", bin);
  const file = join(dir, ".gg.yaml");
  const config = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (!/^model: \S+\/\S+$/m.test(config)) {
    throw new Error(`gg init did not create a .gg.yaml that names a model: ${JSON.stringify(config)}`);
  }
  writeFileSync(file, config.replace(/^model: .*$/m, `model: ${UNKNOWN_MODEL}`));
  // Without specs, no spec is missing a bdd, so gg generate goes on to think with the model.
  rmSync(join(dir, "specs"), { recursive: true });
  const env = { ...outsideHerdr(), GG_MODEL: "" };
  const generated = await gg(["generate", "--force"], dir, "", bin, 1, env);
  if (!generated.stderr.includes(`the model ${UNKNOWN_MODEL} is not one pi knows`)) {
    throw new Error(`gg generate did not read the model of .gg.yaml: ${JSON.stringify(generated.stderr)}`);
  }
}

/** What the mocked oauth backend was sent, and where it listens. */
interface Backend {
  url: string;
  exchanged: Record<string, unknown>[];
  close(): void;
}

/** The tokens the mocked oauth backend exchanges a code for. */
const TOKENS = { access_token: "mock-access-token", refresh_token: "mock-refresh-token", expires_in: 3600 };

/** A mocked oauth backend: a token endpoint that exchanges any code for TOKENS. */
function oauthBackend(): Promise<Backend> {
  const exchanged: Record<string, unknown>[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      exchanged.push(JSON.parse(body || "{}"));
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(TOKENS));
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ url: `http://127.0.0.1:${port}/v1/oauth/token`, exchanged, close: () => server.close() });
    }),
  );
}

/**
 * Signs in with `gg auth` against a mocked oauth backend: the user's browser, sent to
 * the link gg shows, comes back to gg with a code, which gg exchanges at the backend.
 * Checks gg succeeds and stores the backend's credentials where only their owner can read them.
 */
async function authenticated(bin: string): Promise<void> {
  const backend = await oauthBackend();
  const agentDir = mkdtempSync(join(tmpdir(), "gg-evals-pi-"));
  const env = { ...process.env, PI_CODING_AGENT_DIR: agentDir, GG_ANTHROPIC_TOKEN_URL: backend.url };
  const cwd = mkdtempSync(join(tmpdir(), "gg-evals-"));
  writeFileSync(join(cwd, ".gg.yaml"), EMPTY_CONFIG);
  const child = spawn(bin, ["auth"], { cwd, env });
  let stdout = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stderr.on("data", (chunk) => process.stderr.write(chunk));
  const closed = new Promise<number | null>((resolve) => child.on("close", resolve));
  try {
    const link = await new Promise<URL>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`gg auth showed no link to sign in at: ${JSON.stringify(stdout)}`)), 10_000);
      child.stdout.on("data", () => {
        const found = /https:\/\/\S+\/oauth\/authorize\?\S+/.exec(stdout);
        if (found) {
          clearTimeout(timer);
          resolve(new URL(found[0]));
        }
      });
      child.on("close", () => reject(new Error(`gg auth ended without a link to sign in at: ${JSON.stringify(stdout)}`)));
    });
    const back = new URL(link.searchParams.get("redirect_uri") ?? "");
    back.hostname = "127.0.0.1";
    back.searchParams.set("code", "mock-code");
    back.searchParams.set("state", link.searchParams.get("state") ?? "");
    await fetch(back);
    child.stdin.end();
    const code = await closed;
    if (code !== 0) {
      throw new Error(`gg auth exited with ${code}`);
    }
    if (backend.exchanged[0]?.code !== "mock-code") {
      throw new Error(`gg auth did not exchange the code at the mocked oauth backend: ${JSON.stringify(backend.exchanged)}`);
    }
    const file = join(agentDir, "auth.json");
    const stored = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).anthropic : undefined;
    if (stored?.access !== TOKENS.access_token || stored?.refresh !== TOKENS.refresh_token) {
      throw new Error("gg auth did not store the credentials of the mocked oauth backend");
    }
    if ((statSync(file).mode & 0o777) !== 0o600) {
      throw new Error("gg auth stored the credentials where others can read them");
    }
    if (stdout.includes(TOKENS.access_token) || stdout.includes(TOKENS.refresh_token)) {
      throw new Error("gg auth showed the credentials");
    }
  } finally {
    child.kill();
    backend.close();
  }
}

/**
 * Checks the output of `gg plan` against specs/cli/plan/output.tpl, as gg writes it, without
 * the keys the user pressed: either the fixes it suggests, each as the template shows a
 * replaced or a deleted item and each followed by its prompt, then the summary, and, when
 * the summary counts fixes rejected, the template's last line saying plan failed, then the
 * rejected items, one a line; or, when there is nothing to fix, the template's pass line
 * and a summary of nothing changed. The template's code fences, and the blank line before
 * each, are markdown, not output. A pass, which rejected nothing, does not end saying plan
 * failed.
 */
export function checkPlanOutput(stdout: string): void {
  const unfenced = template("specs/cli/plan/output.tpl").replace(/\n*\n```[^\n]*(?=\n|$)/g, "");
  // The examples, each starting with its command line, a line of prose apart.
  const [fixing = "", passing = ""] = unfenced.split(/\n\n[^\n]*:\n+(?=\$ )/);
  const example = (text: string) => text.replace(/^\$ .*\n/, "").replace(/^(Accept\? \(y\/n(?:\/a)?\) )[yna]\n/gm, "$1").replace(/\n*$/, "\n");
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const [intro = ""] = example(fixing).split(/(?=\n {2}# )/);
  // The summary of an example, and the line after it: the line plan ends with when it fails.
  const ending = (text: string) => {
    const [, summary = "", after = ""] = /\n(Lint: [^\n]*)\n([\s\S]*)$/.exec(example(text)) ?? [];
    return { summary, after: after.trim() };
  };
  const fixed = ending(fixing);
  const summary = escape(fixed.summary).replace(/\d+/g, "\\d+");
  const block = String.raw`\n  # specs/\S+ \d+(?:\.\d+)* will be (?:replaced\n  ~ .+\n    -> .+|deleted)\n\nAccept\? \(y/n/a\) `;
  const [pass = ""] = example(passing).split(/(?=\nLint: )/);
  const nothing = escape(ending(passing).summary).replace(/\d+(?= previously)/, "\\d+");
  const failed = `\\n${escape(fixed.after)}\\n(?: {2}- specs/\\S+ \\d+(?:\\.\\d+)*\\n)+`;
  const fixes = new RegExp(`^${escape(intro)}(?:${block})+\\n${summary}\\n(${failed})?$`);
  const passes = new RegExp(`^${escape(pass)}\\n${nothing}\\n$`);
  const matched = fixes.exec(stdout);
  const rejected = /^Lint: \d+ changed, (\d+) rejected/m.exec(stdout)?.[1];
  const ends = matched !== null && (matched[1] !== undefined) === (rejected !== undefined && rejected !== "0");
  if (!ends && !passes.test(stdout)) {
    throw new Error(`the output does not match the template: ${JSON.stringify(stdout)}`);
  }
}

/** A feature spec, in the format of the feature template, that needs no fix. */
const GREET = `# greet

prints a greeting

## 1. requirements
- 1.1 prints "hello world" when run

## 2. evals
- 2.1 checks that running the app prints "hello world"
`;
/** GREET with an item repeating another, which plan suggests a fix for. */
const GREET_OVERLAP = GREET.replace("when run\n", 'when run\n- 1.2 when run, prints "hello world"\n');
/** GREET with an item whose wording can be simplified, which plan suggests replacing. */
const GREET_WORDY = GREET.replace(
  '- 1.1 prints "hello world" when run',
  '- 1.1 in the event that the app is run by the user, it then goes on to print out the words "hello world"',
);
/** GREET with its evals section headed as the feature template does not head it. */
const GREET_MISFORMATTED = GREET.replace("## 2. evals", "## 2. tests");
/** GREET with an item no app can satisfy along with the item it has: generating it fails. */
const GREET_CONFLICT = GREET.replace("when run\n", "when run\n- 1.2 prints nothing at all when run\n");
/** The bdd of GREET_CONFLICT, whose scenarios cannot both pass. */
const GREET_CONFLICT_BDD = {
  "tests/bdd/features/greet.feature":
    'Feature: greet\n\n  @greet-1.1\n  Scenario: prints a greeting\n    When I run the app\n    Then it prints "hello world"\n\n' +
    "  @greet-1.2\n  Scenario: prints nothing\n    When I run the app\n    Then it prints nothing\n",
};
/** Where the evals of `gg plan` keep the feature spec they plan. */
const GREET_FILE = "specs/greet.md";
/** Keys enough to accept, or reject, every fix plan suggests. */
const ACCEPT = "y".repeat(100);
const REJECT = "n".repeat(100);

/** The bdd that covers GREET_FILE, so that the evals of `gg plan` have no bdd to generate. */
const GREET_BDD = {
  "tests/bdd/features/greet.feature": 'Feature: greet\n\n  @greet-1.1\n  Scenario: prints a greeting\n    When I run the app\n    Then it prints "hello world"\n',
};

/** A new app, made with mktemp, holding `files`: its spec GREET_FILE, by default with `spec`, and its bdd. */
async function planApp(spec: string, files: Record<string, string> = {}): Promise<string> {
  const dir = await project();
  for (const [path, content] of Object.entries({ [GREET_FILE]: spec, ...GREET_BDD, ...files })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

/**
 * The output of `gg apply` as it fails to generate GREET_CONFLICT, whose items no app can
 * satisfy together. Its items are recorded in the lockfile first, so that gg apply only
 * generates, and it must fail.
 */
async function failedApply(bin: string): Promise<string> {
  const dir = await planApp(GREET_CONFLICT, GREET_CONFLICT_BDD);
  for (const number of ["1", "1.1", "1.2", "2", "2.1"]) {
    await gg(["state", "add", GREET_FILE, number], dir, "", bin);
  }
  return (await gg(["apply"], dir, "", bin, 1)).stdout;
}

/** A fix as `gg plan --fix` shows it: its item, and the line replacing it, if it is replaced. */
interface Shown {
  file: string;
  number: string;
  replacement: string | undefined;
}

/** The fixes `gg plan --fix` showed. */
function shownFixes(stdout: string): Shown[] {
  const found = stdout.matchAll(/^ {2}# (\S+) (\S+) will be (?:replaced\n {2}~ .*\n {4}-> (.*)|deleted)$/gm);
  return [...found].map(([, file = "", number = "", replacement]) => ({ file, number, replacement }));
}

/** The counts of the summary `gg plan` ends with. Fails when there is none. */
function planSummary(stdout: string): { changed: number; rejected: number } {
  const found = /^Lint: (\d+) changed, (\d+) rejected, \d+ previously passing \(ignored\)\.$/m.exec(stdout);
  if (!found) {
    throw new Error(`gg plan did not end with its summary: ${JSON.stringify(stdout)}`);
  }
  return { changed: Number(found[1]), rejected: Number(found[2]) };
}

/** Plans GREET, which needs no fix, and checks gg plan passes it. */
async function plannedClean(bin: string): Promise<void> {
  const dir = await planApp(GREET);
  const { stdout } = await gg(["plan"], dir, "", bin);
  if (!stdout.includes("No fixes suggested. Specs pass plan.")) {
    throw new Error(`gg plan did not pass a spec with no issues: ${JSON.stringify(stdout)}`);
  }
}

/** Plans GREET_MISFORMATTED, and checks gg plan fails it, flagging the spec. */
async function plannedFormat(bin: string): Promise<void> {
  const dir = await planApp(GREET_MISFORMATTED);
  const planned = await run(bin, ["plan"], dir);
  if (planned.code !== 1 || !new RegExp(`^ {2}# ${GREET_FILE} \\S+ fails plan$`, "m").test(planned.stdout)) {
    throw new Error(`gg plan did not flag a feature spec that does not match the feature template: ${JSON.stringify(planned.stdout)}`);
  }
}

/** Plans GREET_WORDY accepting every fix, and checks each accepted replacement is in the lockfile as it is now. */
async function acceptedIntoLock(bin: string): Promise<void> {
  const dir = await planApp(GREET_WORDY);
  const { stdout } = await gg(["plan", "--fix"], dir, ACCEPT, bin);
  const replaced = shownFixes(stdout).filter((fix) => fix.replacement !== undefined);
  if (replaced.length === 0) {
    throw new Error(`gg plan --fix suggested no replacement: ${JSON.stringify(stdout)}`);
  }
  const listed = (await gg(["state", "ls", "--all"], dir, "", bin)).stdout;
  for (const fix of replaced) {
    const item = `${fix.file}:${numberOf(fix.replacement ?? "")}`;
    if (!lockedItems(dir).includes(item) || !new RegExp(`^${item.replace(/\./g, "\\.")} +unchanged$`, "m").test(listed)) {
      throw new Error(`the accepted change to ${item} is not in the lockfile as it is now: ${JSON.stringify(listed)}`);
    }
  }
}

/** The project's own specs, whose numbering restarts under each heading, and which state one item twice. */
const RESTARTING = `# specs

## 1. requirements
# tech stack
- 1.1 written in typescript
- 1.2 prints "hello world" when run
# coding
- 1.1 100% unit test coverage
- 1.2 prints "hello world" when run
`;
/** Where the evals keep RESTARTING, and the bdd that covers it. */
const RESTARTING_FILES = { "specs/specs.md": RESTARTING, "tests/bdd/features/specs.feature": "Feature: specs\n" };

/** A new app, made with mktemp, holding RESTARTING and its bdd. */
async function restartingApp(): Promise<string> {
  const dir = await project();
  for (const [path, content] of Object.entries(RESTARTING_FILES)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

/**
 * Plans RESTARTING with --fix, accepting every change, until plan exits zero, and checks
 * `gg state ls` then lists no added or modified items.
 */
async function acceptedEverything(bin: string): Promise<void> {
  const dir = await restartingApp();
  for (let runs = 0; ; runs++) {
    if (runs === PLAN_RUNS) {
      throw new Error(`gg plan --fix did not exit zero after ${PLAN_RUNS} runs accepting every change`);
    }
    if ((await run(bin, ["plan", "--fix"], dir, ACCEPT)).code === 0) {
      break;
    }
  }
  const { stdout } = await gg(["state", "ls"], dir, "", bin);
  if (!/^0 modified, 0 added, \d+ unchanged$/m.test(stdout)) {
    throw new Error(`gg state ls lists added or modified items once plan exited zero: ${JSON.stringify(stdout)}`);
  }
}

/** The items `gg state ls` lists as added or modified, as `<spec file>:<number>`. */
function drifted(listed: string): string[] {
  return [...listed.matchAll(/^(\S+:\S+) +(?:added|modified)$/gm)].map(([, item = ""]) => item);
}

/**
 * Plans GREET_OVERLAP rejecting every change, and checks plan exits non-zero and that
 * `gg state ls` lists each item whose change was rejected.
 */
async function rejectedLeftDrifted(bin: string): Promise<void> {
  const dir = await planApp(GREET_OVERLAP);
  const planned = await run(bin, ["plan", "--fix"], dir, REJECT);
  const rejected = shownFixes(planned.stdout);
  if (planned.code === 0 || rejected.length === 0) {
    throw new Error(`gg plan --fix did not exit non-zero when changes were rejected: ${JSON.stringify(planned.stdout)}`);
  }
  const listed = drifted((await gg(["state", "ls"], dir, "", bin)).stdout);
  const missing = rejected.filter((fix) => !listed.includes(`${fix.file}:${fix.number}`));
  if (missing.length > 0) {
    throw new Error(`gg state ls does not list the items whose change was rejected: ${JSON.stringify(missing)}`);
  }
}

/**
 * Plans RESTARTING, whose item numbers repeat, accepting every change, and checks a
 * deletion was accepted and every other item is locked: `gg state ls --all` lists each
 * item of the spec as unchanged.
 */
async function deletedAmongRepeated(bin: string): Promise<void> {
  const dir = await restartingApp();
  const { stdout } = await gg(["plan", "--fix"], dir, ACCEPT, bin);
  if (!shownFixes(stdout).some((fix) => fix.replacement === undefined)) {
    throw new Error(`gg plan --fix suggested no deletion: ${JSON.stringify(stdout)}`);
  }
  const items = readFileSync(join(dir, "specs/specs.md"), "utf8").split("\n").filter((line) => /^\s*(?:-|#+)\s*\d+(?:\.\d+)*\.?\s/.test(line));
  if (items.length >= RESTARTING.split("\n").filter((line) => /^\s*(?:-|#+)\s*\d/.test(line)).length) {
    throw new Error("the accepted deletion was not applied to the spec");
  }
  const listed = (await gg(["state", "ls", "--all"], dir, "", bin)).stdout;
  if (!new RegExp(`^0 modified, 0 added, ${items.length} unchanged$`, "m").test(listed)) {
    throw new Error(`the other items are not locked after the deletion was accepted: ${JSON.stringify(listed)}`);
  }
}

/** The files under `under` of `dir`, with their content. */
function contents(dir: string, under: string): Record<string, string> {
  const root = join(dir, under);
  const walk = (at: string): string[] =>
    readdirSync(at, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(at, entry.name)) : [join(at, entry.name)]));
  return existsSync(root) ? Object.fromEntries(walk(root).map((file) => [relative(dir, file), readFileSync(file, "utf8")])) : {};
}

/**
 * Plans GREET_OVERLAP in an app with src and tests, rejecting every fix, and checks
 * nothing under `protectedDir` changed, while plan ran to its summary.
 */
async function protectedFromPlan(bin: string, protectedDir: string): Promise<void> {
  const dir = await planApp(GREET_OVERLAP, {
    "src/main.ts": 'console.log("hello world");\n',
    "test/main.test.ts": 'import { test } from "bun:test";\n\ntest("prints hello world", () => {});\n',
  });
  const before = contents(dir, protectedDir);
  const { stdout } = await gg(["plan", "--fix"], dir, REJECT, bin, 1);
  planSummary(stdout);
  if (JSON.stringify(contents(dir, protectedDir)) !== JSON.stringify(before)) {
    throw new Error(`gg plan changed ./${protectedDir}`);
  }
}

/** Plans GREET_OVERLAP, rejecting every fix, and checks a y/n/a prompt follows each fix shown. */
async function promptedForEach(bin: string): Promise<void> {
  const dir = await planApp(GREET_OVERLAP);
  const { stdout } = await gg(["plan", "--fix"], dir, REJECT, bin, 1);
  const fixes = shownFixes(stdout).length;
  const prompts = stdout.split("Accept? (y/n/a) ").length - 1;
  if (fixes === 0 || prompts !== fixes) {
    throw new Error(`gg plan --fix showed ${fixes} fixes and ${prompts} y/n/a prompts: ${JSON.stringify(stdout)}`);
  }
}

/** Plans GREET_OVERLAP accepting every fix, and checks each is applied to the spec. */
async function acceptedChanges(bin: string): Promise<void> {
  const dir = await planApp(GREET_OVERLAP);
  const { stdout } = await gg(["plan", "--fix"], dir, ACCEPT, bin);
  const { changed, rejected } = planSummary(stdout);
  if (changed === 0 || rejected !== 0 || changed !== shownFixes(stdout).length || readFileSync(join(dir, GREET_FILE), "utf8") === GREET_OVERLAP) {
    throw new Error(`gg plan --fix did not apply the accepted changes: ${JSON.stringify(stdout)}`);
  }
}

/** Plans GREET_OVERLAP rejecting every fix, and checks the spec is left as it was. */
async function rejectedChanges(bin: string): Promise<void> {
  const dir = await planApp(GREET_OVERLAP);
  const { stdout } = await gg(["plan", "--fix"], dir, REJECT, bin, 1);
  const { changed, rejected } = planSummary(stdout);
  if (rejected === 0 || changed !== 0 || readFileSync(join(dir, GREET_FILE), "utf8") !== GREET_OVERLAP) {
    throw new Error(`gg plan --fix did not reject the changes: ${JSON.stringify(stdout)}`);
  }
}

/** Plans GREET_OVERLAP accepting every fix, and GREET, and checks both outputs against the template. */
async function planOutputMatches(bin: string): Promise<void> {
  const fixed = await gg(["plan", "--fix"], await planApp(GREET_OVERLAP), ACCEPT, bin);
  if (shownFixes(fixed.stdout).length === 0) {
    throw new Error(`gg plan --fix suggested no fix: ${JSON.stringify(fixed.stdout)}`);
  }
  checkPlanOutput(fixed.stdout);
  checkPlanOutput((await gg(["plan"], await planApp(GREET), "", bin)).stdout);
}

/** Plans GREET with --verbose, and checks it shows the agent's output and logs what it does. */
async function plannedVerbose(bin: string): Promise<void> {
  const { stdout, stderr } = await gg(["plan", "--verbose"], await planApp(GREET), "", bin);
  const [said = ""] = stdout.split("\nNo fixes suggested.");
  planSummary(stdout);
  if (!said.includes("[") || stderr.trim() === "") {
    throw new Error(`gg plan --verbose did not output everything: ${JSON.stringify({ stdout, stderr })}`);
  }
}

/** Plans GREET_OVERLAP without --fix, then with it, and checks only --fix suggests fixes. */
async function suggestsOnlyWithFix(bin: string): Promise<void> {
  const dir = await planApp(GREET_OVERLAP);
  const listed = await run(bin, ["plan"], dir);
  if (!listed.stdout.includes("fails plan") || listed.stdout.includes("->") || listed.stdout.includes("Accept? (y/n/a)")) {
    throw new Error(`gg plan without --fix did not only list the specs failing plan: ${JSON.stringify(listed.stdout)}`);
  }
  const { stdout } = await gg(["plan", "--fix"], dir, REJECT, bin, 1);
  if (shownFixes(stdout).length === 0 || !stdout.includes("Accept? (y/n/a)")) {
    throw new Error(`gg plan --fix suggested no fix: ${JSON.stringify(stdout)}`);
  }
}

/**
 * A herdr whose cli only keeps the arguments it is called with, one call per line, in the
 * file `calls`, as the environment of a herdr pane that runs it.
 */
function fakeHerdr(dir: string, calls: string): NodeJS.ProcessEnv {
  const bin = join(dir, "herdr");
  writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${calls}'\n`);
  chmodSync(bin, 0o755);
  return { ...process.env, HERDR_ENV: "1", HERDR_PANE_ID: "gg-evals", HERDR_BIN_PATH: bin };
}

/**
 * The statuses gg reported to herdr, in the order it reported them, from the herdr cli calls
 * in `calls`: herdr shows an agent that reports idle after working as done.
 */
function herdrStatuses(calls: string): string[] {
  const lines = existsSync(calls) ? readFileSync(calls, "utf8").split("\n").filter((line) => line !== "") : [];
  return lines.map((line) => {
    const report = /^pane report-agent gg-evals --source gg --agent gg --state (\S+) --seq \d+$/.exec(line);
    return report?.[1] === "idle" ? "done" : (report?.[1] ?? line);
  });
}

/**
 * Runs `gg <args>` on GREET, accepting every fix, as if in a herdr pane whose herdr is a
 * fake, and checks gg told herdr it was working, then that it was done.
 */
async function notifiesHerdr(bin: string, args: string[]): Promise<void> {
  const dir = await planApp(GREET);
  const herdrDir = mkdtempSync(join(tmpdir(), "gg-evals-herdr-"));
  const calls = join(herdrDir, "calls");
  await gg(args, dir, ACCEPT, bin, 0, fakeHerdr(herdrDir, calls));
  const told = herdrStatuses(calls);
  if (JSON.stringify(told) !== JSON.stringify(["working", "done"])) {
    throw new Error(`gg ${args.join(" ")} told herdr ${JSON.stringify(told)}, not that it was working, then done`);
  }
}

/** What `hc get` shows of a terminal's status: the app reporting it and its state. */
interface HcStatus {
  app?: string;
  state?: string;
}

/** How long the eval of gg in a herdr-app terminal waits for gg to finish. */
const HC_TIMEOUT_MS = 30 * 60 * 1000;

/** The status `hc get` shows of the terminal `address`, as `<app> <state>`, or `none`. */
async function hcStatus(address: string): Promise<string> {
  const got = await run("hc", ["get", address, "--json"], PROJECT, "", outsideHerdr(), true);
  if (got.code !== 0) {
    throw new Error(`hc get ${address} failed: ${got.stderr.trim()}`);
  }
  const status = (JSON.parse(got.stdout) as { status: HcStatus | null }).status;
  return status ? `${status.app ?? ""} ${status.state ?? ""}` : "none";
}

/** The environment gg runs with in a herdr-app terminal: the harness's own, but not that of the terminal it runs in. */
function terminalEnv(): string[] {
  return Object.entries(outsideHerdr())
    .filter(([name, value]) => value !== undefined && !name.startsWith("HC_") && !name.startsWith("HERDR_") && !name.includes("="))
    .map(([name, value]) => `${name}=${value}`);
}

/**
 * Runs `gg plan` on GREET in a new herdr-app terminal, with `hc run`, and checks, with
 * `hc get`, that its terminal shows the status app gg, state working while gg runs, then
 * state done once it has exited. The terminal is killed and removed afterwards.
 */
async function reportsToHerdrApp(bin: string): Promise<void> {
  const dir = await planApp(GREET);
  const aside = mkdtempSync(join(tmpdir(), "gg-evals-hc-"));
  const exited = join(aside, "exit");
  const script = `"$0" plan </dev/null >"${join(aside, "output")}" 2>&1; echo $? >"${exited}"; sleep 600`;
  const started = await run("hc", ["run", "--bg", "--no-notify", "--json", "--cwd", dir, "--", "env", ...terminalEnv(), "sh", "-c", script, bin], dir);
  if (started.code !== 0) {
    throw new Error(`hc run could not start a herdr-app terminal: ${started.stderr.trim()}`);
  }
  const { address } = JSON.parse(started.stdout) as { address: string };
  try {
    const seen: string[] = [];
    for (const deadline = Date.now() + HC_TIMEOUT_MS; !existsSync(exited); ) {
      if (Date.now() > deadline) {
        throw new Error("gg plan did not finish in its herdr-app terminal");
      }
      const status = await hcStatus(address);
      if (seen[seen.length - 1] !== status) {
        seen.push(status);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const done = await hcStatus(address);
    if (!seen.includes("gg working") || done !== "gg done") {
      throw new Error(`hc get showed ${JSON.stringify([...seen, done])}, not app gg working, then done once gg plan exited`);
    }
  } finally {
    await run("hc", ["kill", address], dir, "", outsideHerdr(), true);
    await run("hc", ["rm", address], dir, "", outsideHerdr(), true);
  }
}

/** An eval of an item of a spec's `evals` section: it fails by throwing. */
interface Eval {
  id: string;
  description: string;
  run(bin: string): Promise<void>;
}

/** The evals, by spec item, with the gg binary each runs. */
export const EVALS: Eval[] = [
  {
    id: "cli-apply-apply-2.1",
    description: "scaffolds a new app (using mktemp), adds a new feature and `gg apply` is successful",
    run: applied,
  },
  {
    id: "cli-apply-apply-2.2",
    description: "verifies that generate output matches `./output.tpl` on success and `./failure-output.tpl` on failure",
    run: async (bin) => {
      checkApplyOutput(await runthrough(bin));
      checkApplyFailureOutput(await failedApply(bin));
    },
  },
  { id: "cli-apply-apply-2.3", description: "notifies herdr when working and when done", run: (bin) => notifiesHerdr(bin, ["apply"]) },
  { id: "cli-apply-apply-2.4", description: "can update the project README", run: updatesReadme },
  { id: "cli-apply-apply-2.5", description: "ensure coding follows the coding guidelines requirements from 1.10", run: followsGuidelines },
  { id: "cli-apply-apply-2.6", description: "ensure that the generate skill can not modify ./specs under any conditions", run: specsUntouched },
  { id: "cli-apply-apply-2.7", description: "the app generated in 2.1 reports 100% unit test coverage when its unit tests run", run: fullCoverage },
  {
    id: "cli-apply-apply-2.8",
    description: "the app generated in 2.1 reads its config from environment variables and logs to stdout",
    run: twelveFactorConfigAndLogs,
  },
  {
    id: "cli-apply-apply-2.9",
    description: "`gg apply` exits non-zero when the agent stops without a summary",
    run: stoppedWithoutSummary,
  },
  {
    id: "cli-auth-auth-2.1",
    description: "auths in succesfully against a mocked oauth backend",
    run: authenticated,
  },
  {
    id: "config-config-2.1",
    description: "checks the config is there and the values are being read in",
    run: configRead,
  },
  {
    id: "cli-init-init-2.2",
    description: "initialises a new app (via mktemp) and ensures `.gg.yaml` config gets created succesfully",
    run: initialisedConfig,
  },
  {
    id: "cli-init-init-2.1",
    description: "initialises a new app (via mktemp) and ensures `./specs/specs.md` is created successfully",
    run: initialised,
  },
  { id: "cli-plan-plan-2.1", description: "can succesfully plan spec file with no issues", run: plannedClean },
  { id: "cli-plan-plan-2.2", description: "planer detects issue with feature spec not matching the format", run: plannedFormat },
  { id: "cli-plan-plan-2.3", description: "accepting a suggested change updates the change into the lockfile", run: acceptedIntoLock },
  {
    id: "herdr-integration-herdr-integration-2.1",
    description: "runs gg apply and ensures that herdr agent pane gets notified of working status",
    run: (bin) => notifiesHerdr(bin, ["apply"]),
  },
  {
    id: "herdr-integration-herdr-integration-2.2",
    description: "runs gg plan in a herdr-app terminal and `hc get` shows status app `gg`, state `working`, then `done` once it exits",
    run: reportsToHerdrApp,
  },
  {
    id: "cli-plan-plan-2.4",
    description:
      "plans a project (via mktemp) whose spec file restarts numbering under each heading and states one item twice, accepts every change, and when plan exits zero `gg state ls` lists no added or modified items",
    run: acceptedEverything,
  },
  { id: "cli-plan-plan-2.5", description: "can not edit `./specs` dir", run: (bin) => protectedFromPlan(bin, "specs") },
  { id: "cli-plan-plan-2.6", description: "can not edit `./src` dir", run: (bin) => protectedFromPlan(bin, "src") },
  { id: "cli-plan-plan-2.7", description: "can not edit `./test` dir", run: (bin) => protectedFromPlan(bin, "test") },
  { id: "cli-plan-plan-2.8", description: "user is presented with a y/n/a prompt for each suggested change", run: promptedForEach },
  { id: "cli-plan-plan-2.9", description: "user can accept changes", run: acceptedChanges },
  { id: "cli-plan-plan-2.10", description: "user can reject changes", run: rejectedChanges },
  { id: "cli-plan-plan-2.11", description: "plan output matches `./output.tpl`", run: planOutputMatches },
  { id: "cli-plan-plan-2.12", description: "plan output outputs everything with --verbose", run: plannedVerbose },
  { id: "cli-plan-plan-2.13", description: "only provides auto suggestions when --fix flag is provided", run: suggestsOnlyWithFix },
  { id: "cli-plan-plan-2.14", description: "notifies herdr when working and when done", run: (bin) => notifiesHerdr(bin, ["plan"]) },
  { id: "cli-plan-plan-2.15", description: "rejecting a change makes plan exit non-zero and leaves that item listed by `gg state ls`", run: rejectedLeftDrifted },
  { id: "cli-plan-plan-2.16", description: "accepting a deletion in a file with repeated item numbers leaves the other items locked", run: deletedAmongRepeated },
  {
    id: "cli-scaffold-feature-feature-2.1",
    description: "scaffolds a new hello-world feature and verifies `./specs/hello-world/hello-world.md` is created",
    run: scaffolded,
  },
  {
    id: "cli-test-test-2.1",
    description: "runs `gg test` and verifies its output matches `./output.tpl`",
    run: async (bin) => checkTestOutput((await gg(["test"], failingProject(), "", bin, 1)).stdout),
  },
  {
    id: "cli-state-add-add-2.1",
    description: "can add a spec to lockfile via `gg state add ...`",
    run: addedToLock,
  },
  {
    id: "cli-state-add-add-2.2",
    description: "can add one item of a repeated number via `gg state add ... --path ...`, leaving the others unlocked",
    run: addedByPath,
  },
  {
    id: "cli-state-add-add-2.3",
    description: "fails on a repeated number without `--path`",
    run: (bin) => refusedWithoutPath(bin, "add", false),
  },
  {
    id: "cli-state-ls-ls-2.1",
    description: "can list spec state",
    run: (bin) => listed(bin, false),
  },
  {
    id: "cli-state-ls-ls-2.2",
    description: "can list spec state including unchanged",
    run: (bin) => listed(bin, true),
  },
  {
    id: "cli-state-rm-rm-2.1",
    description: "can remove a spec from the lockfile via `gg state rm ...`",
    run: removedFromLock,
  },
  {
    id: "cli-state-rm-rm-2.2",
    description: "can remove one item of a repeated number via `gg state rm ... --path ...`, leaving the others locked",
    run: removedByPath,
  },
  {
    id: "cli-state-rm-rm-2.3",
    description: "fails on a repeated number without `--path`",
    run: (bin) => refusedWithoutPath(bin, "rm", true),
  },
];

/** A row of the table of results, as `width` wide as the ids' column. */
function row(id: string, outcome: string, description: string, width: number): string {
  return `${id.padEnd(width)}${outcome.padEnd(8)}${description}`;
}

/** The evals of the spec file `spec`, e.g. `specs/cli/plan/plan.md`: those whose id is its name, then a number. */
export function evalsOf(spec: string): Eval[] {
  const name = spec.replace(/^(\.\/)?specs\//, "").replace(/\.md$/, "").split("/").join("-");
  return EVALS.filter((each) => each.id.startsWith(`${name}-`) && /^\d/.test(each.id.slice(name.length + 1)));
}

/** The evals the harness's arguments `args` say to run: those of the spec after `--spec`, or every eval. */
export function selected(args: string[]): Eval[] {
  const at = args.indexOf("--spec");
  const spec = at < 0 ? undefined : args[at + 1];
  return spec === undefined ? EVALS : evalsOf(spec);
}

/**
 * Runs every eval, or with `--spec <spec file>` only those of that spec, streaming the table of results as it goes: first how many evals run
 * (`1..<n>`), then its header, then each eval's row once it has run. Why each eval that
 * failed did goes to stderr.
 */
async function main(): Promise<number> {
  const evals = selected(process.argv.slice(2));
  const width = Math.max(4, ...evals.map((each) => each.id.length)) + 2;
  console.log(`1..${evals.length}`);
  console.log(row("EVAL", "RESULT", "DESCRIPTION", width));
  let failed = 0;
  for (const each of evals) {
    let outcome = "passed";
    try {
      if (!existsSync(GG)) {
        throw new Error(`the gg binary ${GG} does not exist: run \`make build\` first`);
      }
      await each.run(GG);
    } catch (error) {
      console.error(`${each.id}: ${(error as Error).message}`);
      outcome = "failed";
      failed++;
    }
    console.log(row(each.id, outcome, each.description, width));
  }
  return failed === 0 ? 0 : 1;
}

if (import.meta.main) {
  process.exit(await main());
}
