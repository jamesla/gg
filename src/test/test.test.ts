import { expect, test as unit } from "bun:test";
import { chmodSync, existsSync, mkdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { sink, tempDir } from "../../tests/unit/helpers";
import type { Agent } from "../agent/agent";
import type { Ran, Run } from "./run";
import { BddProgress, EvalsProgress, evalsResult, lineFeed, remove, report, type Spec, specOf, specUnitTests, STUBBED_WARNING, test, unitResult, unmarked, writable } from "./test";
import { readFileSync } from "node:fs";

const ok = (stdout: string, stderr = ""): Ran => ({ code: 0, stdout, stderr });

/** A clock that moves on by `step` milliseconds each time it is read. */
function clock(step = 1500): () => number {
  let time = 0;
  return () => (time += step) - step;
}

unit("unitResult counts bun test's passes and failures and names each failure", () => {
  const stderr = "a.test.ts:\n(pass) adds [0.03ms]\nerror: no\n(fail) subs [0.12ms]\n(fail) divides\n\n 1 pass\n 2 fail\n";
  expect(unitResult({ code: 1, stdout: "", stderr })).toEqual({ suite: "unit", passed: 1, failed: 2, failures: ["subs", "divides"] });
  expect(unitResult(ok(""))).toEqual({ suite: "unit", passed: 0, failed: 0, failures: [] });
});

unit("evalsResult reads the eval harness's table", () => {
  const stdout = "2.1 failed  before the table\nEVAL  RESULT  DESCRIPTION\n2.1   failed  verifies a\n2.2   passed  verifies b\n";
  expect(evalsResult(ok(stdout))).toEqual({ suite: "evals", passed: 1, failed: 1, failures: ["2.1 verifies a"], stubbed: [] });
  expect(evalsResult(ok("no table"))).toEqual({ suite: "evals", passed: 0, failed: 0, failures: [], stubbed: [] });
  const why = { code: 1, stdout: "EVAL  RESULT  DESCRIPTION\n2.1  failed  a\n2.2  failed  b\n2.3  failed  c", stderr: "2.1: it broke\nat x\n2.2: \n" };
  expect(evalsResult(why).failures).toEqual(["2.1 a\n    why: it broke", "2.2 b", "2.3 c"]);
});

unit("lineFeed passes on each whole line once its end has come", () => {
  const lines: string[] = [];
  const feed = lineFeed((line) => lines.push(line));
  feed("one\ntw");
  expect(lines).toEqual(["one"]);
  feed("o\n\nthree");
  expect(lines).toEqual(["one", "two", ""]);
  feed("\n");
  expect(lines).toEqual(["one", "two", "", "three"]);
});

/** Cucumber's messages of a run of scenarios, each as `[uri, name, ...step statuses]`, once each ends. */
function messages(scenarios: [string, string, ...string[]][], retried: number[] = []): string[] {
  const lines = scenarios.map(([uri, name], at) => ({ pickle: { id: `p${at}`, uri, name } }));
  const run: object[] = [...lines, { testRunStarted: {} }];
  scenarios.forEach((_, at) => run.push({ testCase: { id: `c${at}`, pickleId: `p${at}` } }));
  scenarios.forEach(([, , ...steps], at) => {
    run.push({ testCaseStarted: { id: `s${at}`, testCaseId: `c${at}` } });
    steps.forEach((status) => run.push({ testStepFinished: { testCaseStartedId: `s${at}`, testStepResult: { status } } }));
    run.push({ testCaseFinished: { testCaseStartedId: `s${at}`, willBeRetried: retried.includes(at) } });
  });
  run.push({ testRunFinished: {} });
  return run.map((message) => JSON.stringify(message));
}

unit("BddProgress shows how many features run, then each feature as its scenarios end, and keeps their results", () => {
  const said: string[] = [];
  const followed = new BddProgress((text) => said.push(text), clock());
  const lines = messages([
    ["b.feature", "fails", "PASSED", "FAILED"],
    ["b.feature", "passes", "PASSED"],
    ["a.feature", "undefined", "UNDEFINED"],
    ["a.feature", "retried", "FAILED"],
    ["a.feature", "passes", "PASSED"],
  ], [3]);
  for (const line of ["not json", JSON.stringify({ testStepFinished: { testCaseStartedId: "none" } }), JSON.stringify({ testCaseFinished: { testCaseStartedId: "none" } }), ...lines]) {
    followed.message(line);
  }
  followed.end();
  expect(said).toEqual(["running 2 features", "b.feature failed (1.5s)", "a.feature failed (1.5s)"]);
  expect(followed.result).toEqual({ suite: "bdd", passed: 2, failed: 2, failures: ["b.feature: fails", "a.feature: undefined"], stubbed: [] });
});

unit("BddProgress shows a feature whose scenarios all pass as passed, and that no feature ran when cucumber never started", () => {
  const said: string[] = [];
  const followed = new BddProgress((text) => said.push(text), clock(100));
  messages([["a.feature", "passes", "PASSED"]]).forEach((line) => followed.message(line));
  expect(said).toEqual(["running 1 features", "a.feature passed (0.1s)"]);
  const none: string[] = [];
  new BddProgress((text) => none.push(text), clock()).end();
  expect(none).toEqual(["running 0 features"]);
});

unit("BddProgress counts only the features with a scenario to run, not those cucumber's config filters out", () => {
  const said: string[] = [];
  const followed = new BddProgress((text) => said.push(text), clock());
  followed.message(JSON.stringify({ pickle: { id: "skipped", uri: "skipped.feature", name: "skipped" } }));
  messages([["a.feature", "passes", "PASSED"]]).forEach((line) => followed.message(line));
  expect(said[0]).toBe("running 1 features");
});

unit("EvalsProgress shows how many evals run, then each eval as its row comes", () => {
  const said: string[] = [];
  const followed = new EvalsProgress((text) => said.push(text), clock(2000));
  for (const line of ["1..2", "x   failed  before the table", "EVAL  RESULT  DESCRIPTION", "1.1   passed  verifies a", "1..9", "2.1   failed  verifies b"]) {
    followed.line(line);
  }
  followed.end();
  expect(said).toEqual(["running 2 evals", "1.1 verifies a passed (2.0s)", "2.1 verifies b failed (2.0s)"]);
  const unplanned: string[] = [];
  const other = new EvalsProgress((text) => unplanned.push(text), clock());
  ["EVAL  RESULT  DESCRIPTION", "1.1  passed  a"].forEach((line) => other.line(line));
  other.end();
  expect(unplanned).toEqual(["1.1 a passed (1.5s)", "running 1 evals"]);
});

// spec: cli-test-test-1.5, cli-test-test-1.6
unit("an eval marked stubbed ends its description with # stubbed, which gg test leaves out", () => {
  expect(unmarked("verifies a # stubbed")).toEqual({ description: "verifies a", stubbed: true });
  expect(unmarked("verifies a")).toEqual({ description: "verifies a", stubbed: false });
  const stdout = "EVAL  RESULT  DESCRIPTION\n1.1   passed  verifies a # stubbed\n2.1   failed  verifies b # stubbed\n2.2   passed  verifies c\n";
  expect(evalsResult(ok(stdout))).toEqual({ suite: "evals", passed: 2, failed: 1, failures: ["2.1 verifies b"], stubbed: ["1.1 verifies a", "2.1 verifies b"] });
  const said: string[] = [];
  const followed = new EvalsProgress((text) => said.push(text), clock(2000));
  ["1..1", "EVAL  RESULT  DESCRIPTION", "1.1   passed  verifies a # stubbed"].forEach((line) => followed.line(line));
  expect(said).toEqual(["running 1 evals", "1.1 verifies a passed (2.0s)"]);
});

unit("BddProgress keeps the scenarios tagged @stubbed that ran", () => {
  const followed = new BddProgress(() => {}, clock());
  const lines = messages([
    ["a.feature", "stubbed", "PASSED"],
    ["a.feature", "real", "PASSED"],
  ]).map((line) => line.replace('"name":"stubbed"', '"name":"stubbed","tags":[{"name":"@stubbed"}]'));
  lines.forEach((line) => followed.message(line));
  expect(followed.result.stubbed).toEqual(["a.feature: stubbed"]);
});

unit("report warns that the marked tests that ran may not be representative, listing each, before the summary", () => {
  const shown = report([
    { suite: "unit", passed: 1, failed: 0, failures: [] },
    { suite: "bdd", passed: 2, failed: 0, failures: [], stubbed: ["a.feature: one"] },
    { suite: "evals", passed: 1, failed: 1, failures: ["2.1 b"], stubbed: ["1.1 a"] },
  ]);
  expect(shown).toBe(
    "\nsuite  result  passed  failed\nunit   passed  1       0\nbdd    passed  2       0\nevals  failed  1       1\n\n" +
      "  # evals\n  - 2.1 b\n\n" +
      `${STUBBED_WARNING}\n\n  # bdd\n  - a.feature: one\n\n  # evals\n  - 1.1 a\n\n` +
      "Test: failure. 2 of 3 suites passed, 4 tests passed, 1 failed.\n",
  );
});

unit("report shows the table, what failed in each suite, then the summary", () => {
  const shown = report([
    { suite: "unit", passed: 12, failed: 0, failures: [] },
    { suite: "bdd", passed: 3, failed: 1, failures: ["a.feature: one"] },
    { suite: "evals", passed: 0, failed: 0, failures: ["`bun src/test/evals.ts` exited with 1"] },
  ]);
  expect(shown).toBe(
    "\nsuite  result  passed  failed\nunit   passed  12      0\nbdd    failed  3       1\nevals  failed  0       0\n\n" +
      "  # bdd\n  - a.feature: one\n\n  # evals\n  - `bun src/test/evals.ts` exited with 1\n\n" +
      "Test: failure. 1 of 3 suites passed, 15 tests passed, 1 failed.\n",
  );
});

/**
 * A run of the suites: each command answers as `answers` says, writes cucumber's messages
 * and passes on its stdout as it comes. Cucumber takes `wait` milliseconds after writing them.
 */
function fakeRun(answers: Record<string, Ran>, cucumber: string[] = [], wait = 0): { run: Run; ran: string[] } {
  const ran: string[] = [];
  const run: Run = async (command, args, cwd, onStdout) => {
    ran.push(`${cwd}: ${command} ${args.slice(0, 1).join(" ")}`);
    const format = command === "cucumber" ? args[1] : undefined;
    if (format !== undefined && cucumber.length > 0) {
      writeFileSync(format.slice("message:".length), `${cucumber.join("\n")}\n`);
      await Bun.sleep(wait);
    }
    const answer = answers[command === "cucumber" ? command : (args[0] as string)] ?? ok("");
    onStdout?.(answer.stdout);
    return answer;
  };
  return { run, ran };
}

unit("test runs every suite in the project, in order, streaming their progress, and succeeds when all pass", async () => {
  const root = tempDir();
  const cucumber = messages([["a.feature", "one", "PASSED"]]);
  const { run, ran } = fakeRun(
    { test: ok("", " 2 pass\n 0 fail\n"), "src/test/evals.ts": ok("1..1\nEVAL  RESULT  DESCRIPTION\n2.1  passed  a") },
    cucumber,
    250,
  );
  const out = sink();
  expect(await test(run, root, [], out.write, clock(1000))).toBe(0);
  expect(ran).toEqual([`${root}: bun test`, `${root}: cucumber --format`, `${root}: bun src/test/evals.ts`]);
  expect(out.text()).toBe(
    "\n" +
      "⏺ unit   running\n⏺ unit   passed  2 passed, 0 failed (1.0s)\n" +
      "⏺ bdd    running 1 features\n⏺ bdd    a.feature passed (1.0s)\n⏺ bdd    passed  1 passed, 0 failed (3.0s)\n" +
      "⏺ evals  running 1 evals\n⏺ evals  2.1 a passed (1.0s)\n⏺ evals  passed  1 passed, 0 failed (4.0s)\n" +
      "\nsuite  result  passed  failed\nunit   passed  2       0\nbdd    passed  1       0\nevals  passed  1       0\n\n" +
      "Test: success. 3 of 3 suites passed, 4 tests passed, 0 failed.\n",
  );
});

unit("test runs just the suites named, and fails a suite that fails without naming a test", async () => {
  const { run, ran } = fakeRun({
    test: { code: 1, stdout: "", stderr: " 1 pass\n 0 fail\ncoverage threshold not met\n" },
    "src/test/evals.ts": { code: null, stdout: "", stderr: "" },
  });
  const out = sink();
  expect(await test(run, "/p", ["evals", "unit"], out.write)).toBe(1);
  expect(ran).toEqual(["/p: bun test", "/p: bun src/test/evals.ts"]);
  expect(out.text()).toContain("⏺ unit   failed  1 passed, 0 failed (");
  expect(out.text()).toContain("⏺ evals  running 0 evals\n⏺ evals  failed  0 passed, 0 failed (");
  expect(out.text()).toContain("  # unit\n  - `bun test` exited with 1: coverage threshold not met\n");
  expect(out.text()).toContain("  # evals\n  - `bun src/test/evals.ts` did not run\n");
  expect(out.text()).toEndWith("Test: failure. 0 of 2 suites passed, 1 tests passed, 0 failed.\n");
});

unit("test fails the bdds when cucumber reports nothing", async () => {
  const { run } = fakeRun({ cucumber: { code: 1, stdout: "", stderr: "cucumber: no\n" } });
  const out = sink();
  expect(await test(run, "/p", ["bdd"], out.write)).toBe(1);
  expect(out.text()).toContain("⏺ bdd    running 0 features\n");
  expect(out.text()).toContain("  - `cucumber --format message:");
  expect(out.text()).toContain("` exited with 1: cucumber: no\n");
});

unit("test runs each suite with its temporary files in a directory of the run, and deletes it once they complete", async () => {
  const made: string[] = [];
  const envs: (Record<string, string> | undefined)[] = [];
  const run: Run = async (command, args, cwd, onStdout, env) => {
    envs.push(env);
    const dir = env?.TMPDIR as string;
    mkdirSync(join(dir, `${args[0]}-dir`), { recursive: true });
    writeFileSync(join(dir, `${args[0]}-dir`, "file"), "temporary");
    made.push(join(dir, `${args[0]}-dir`));
    return { code: 1, stdout: "", stderr: "" };
  };
  expect(await test(run, tempDir(), [], sink().write)).toBe(1);
  expect(made).toHaveLength(3);
  const dir = envs[0]?.TMPDIR as string;
  expect(dir).toContain("gg-test-");
  expect(envs).toEqual([{ TMPDIR: dir, TMP: dir, TEMP: dir }, { TMPDIR: dir, TMP: dir, TEMP: dir }, { TMPDIR: dir, TMP: dir, TEMP: dir }]);
  expect(made.filter((path) => existsSync(path))).toEqual([]);
  expect(existsSync(dir)).toBe(false);
});

unit("test deletes the temporary files of the suites even when a suite throws", async () => {
  let dir = "";
  const run: Run = async (_command, _args, _cwd, _onStdout, env) => {
    dir = env?.TMPDIR as string;
    writeFileSync(join(dir, "file"), "temporary");
    throw new Error("broken");
  };
  await expect(test(run, tempDir(), ["unit"], sink().write)).rejects.toThrow("broken");
  expect(dir).not.toBe("");
  expect(existsSync(dir)).toBe(false);
});

/** Writes `files` in the project `root`. */
function files(root: string, written: Record<string, string>): void {
  for (const [path, content] of Object.entries(written)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

unit("specOf names a spec file of the project, its name, bdd and folders, and refuses anything else", () => {
  const root = tempDir();
  files(root, { "specs/cli/plan/plan.md": "- 1.1 a\n", "README.md": "# r\n", "specs/dir.md/x": "" });
  expect(specOf(root, "./specs/cli/plan/plan.md", ["bdd"])).toEqual({
    spec: { file: "specs/cli/plan/plan.md", name: "cli-plan-plan", feature: "tests/bdd/features/cli/plan/plan.feature", folders: ["plan", "cli"] },
  });
  expect(specOf(root, "specs/cli/plan/plan.md", [])).toEqual({ failure: expect.stringContaining("--unit, --bdd, --evals") });
  for (const file of ["README.md", "specs/nope.md", "specs/dir.md", "specs/cli/plan"]) {
    expect(specOf(root, file, ["unit"])).toEqual({ failure: expect.stringContaining(`${file} is not a spec file of the project`) });
  }
});

unit("specUnitTests finds the unit tests of the closest feature folder named after the spec", () => {
  const root = tempDir();
  files(root, {
    "src/state/lock.test.ts": "",
    "src/state/lock.ts": "",
    "src/add.spec.js": "",
    "src/plan/plan_test.ts": "",
    "node_modules/state/x.test.ts": "",
    "tests/bdd/state/x.test.ts": "",
    "tests/unit/state.test.ts": "",
  });
  const spec = (folders: string[]): Spec => ({ file: "", name: "", feature: "", folders });
  expect(specUnitTests(root, spec(["add", "state", "cli"]))).toEqual(["src/add.spec.js"]);
  expect(specUnitTests(root, spec(["rm", "state", "cli"])).sort()).toEqual(["src/state/lock.test.ts", "tests/unit/state.test.ts"]);
  expect(specUnitTests(root, spec(["plan"]))).toEqual(["src/plan/plan_test.ts"]);
  expect(specUnitTests(root, spec(["herdr-integration"]))).toEqual([]);
});

unit("test, given a spec, runs only its unit tests without coverage, its bdd and its evals", async () => {
  const root = tempDir();
  files(root, {
    "bunfig.toml": "[test]\nroot = \"src\"\ncoverage = true\ncoverageThreshold = 1.0\n",
    "specs/gg/lint.md": "- 1.1 a\n",
    "src/lint/lint.test.ts": "",
    "src/plan/plan.test.ts": "",
    "tests/bdd/features/gg/lint.feature": "Feature: lint\n",
  });
  const found = specOf(root, "specs/gg/lint.md", ["unit"]);
  const spec = (found as { spec: Spec }).spec;
  const args: string[][] = [];
  let config = "";
  let cucumber = "";
  const run: Run = async (_command, given) => {
    args.push(given);
    if (given[0]?.startsWith("--config=")) {
      config = readFileSync(given[0].slice("--config=".length), "utf8");
    }
    if (given[0] === "--format") {
      cucumber = readFileSync(join(root, given[3] as string), "utf8");
    }
    return ok(" 1 pass\n 0 fail\n");
  };
  expect(await test(run, root, ["unit", "bdd", "evals"], sink().write, Date.now, spec)).toBe(0);
  expect(args[0]?.slice(1)).toEqual(["test", "./src/lint/lint.test.ts"]);
  expect(config).toBe("[test]\nroot = \"src\"\n");
  expect(args[1]?.[2]).toBe("--config");
  expect(JSON.parse(cucumber)).toEqual({ default: { paths: ["tests/bdd/features/gg/lint.feature"] } });
  expect(args[2]).toEqual(["src/test/evals.ts", "--spec", "specs/gg/lint.md"]);
});

unit("test, given a spec without unit tests or a bdd, runs no unit tests and fails its bdds", async () => {
  const root = tempDir();
  files(root, { "specs/gg/lint.md": "- 1.1 a\n" });
  const spec = (specOf(root, "specs/gg/lint.md", ["unit"]) as { spec: Spec }).spec;
  const { run, ran } = fakeRun({});
  const out = sink();
  expect(await test(run, root, ["unit", "bdd"], out.write, Date.now, spec)).toBe(1);
  expect(ran).toEqual([]);
  expect(out.text()).toContain("⏺ unit   passed  0 passed, 0 failed (");
  expect(out.text()).toContain("⏺ bdd    running 0 features\n");
  expect(out.text()).toContain("  - tests/bdd/features/gg/lint.feature does not exist: specs/gg/lint.md has no bdd\n");
});

unit("test, given a spec, runs its bdd with the project's cucumber config, only its feature", async () => {
  const root = tempDir();
  files(root, {
    "cucumber.json": JSON.stringify({ default: { paths: ["tests/**/*.feature"], import: ["main.ts"] }, other: {} }),
    "specs/gg/lint.md": "- 1.1 a\n",
    "tests/bdd/features/gg/lint.feature": "Feature: lint\n",
  });
  const spec = (specOf(root, "specs/gg/lint.md", ["bdd"]) as { spec: Spec }).spec;
  let cucumber = "";
  const run: Run = async (_command, given) => {
    cucumber = readFileSync(join(root, given[3] as string), "utf8");
    return ok("");
  };
  await test(run, root, ["bdd"], sink().write, Date.now, spec);
  expect(JSON.parse(cucumber)).toEqual({ default: { paths: ["tests/bdd/features/gg/lint.feature"], import: ["main.ts"] }, other: {} });
});

// spec: cli-test-test-1.2
unit("remove deletes the temporary files, trying again while they cannot be removed, until it gives up", async () => {
  const dir = tempDir();
  writeFileSync(join(dir, "file"), "kept");
  let busy = true;
  const del = (target: string) => {
    if (busy) throw new Error("busy");
    rmSync(target, { recursive: true, force: true });
  };
  expect(await remove(dir, 200, del)).toBe(false);
  expect(existsSync(join(dir, "file"))).toBe(true);
  setTimeout(() => (busy = false), 200);
  expect(await remove(dir, 5000, del)).toBe(true);
  expect(existsSync(dir)).toBe(false);
});

// spec: cli-test-test-1.8
unit("remove deletes read-only files in read-only folders, leaving what a symbolic link names", async () => {
  const dir = tempDir();
  const outside = tempDir();
  chmodSync(outside, 0o500);
  mkdirSync(join(dir, "locked/deeper"), { recursive: true });
  writeFileSync(join(dir, "locked/deeper/file"), "read-only");
  chmodSync(join(dir, "locked/deeper/file"), 0o400);
  symlinkSync(outside, join(dir, "locked/link"));
  chmodSync(join(dir, "locked/deeper"), 0o500);
  chmodSync(join(dir, "locked"), 0o000);
  expect(await remove(dir, 0)).toBe(true);
  expect(existsSync(dir)).toBe(false);
  expect(statSync(outside).mode & 0o777).toBe(0o500);
  chmodSync(outside, 0o700);
});

// spec: cli-test-test-1.8
unit("writable skips what is gone", () => {
  expect(() => writable(join(tempDir(), "gone"))).not.toThrow();
});

// spec: cli-test-test-1.10
unit("evalsResult gives each failed eval that shares a number its own reason", () => {
  const ran = { code: 1, stdout: "EVAL  RESULT  DESCRIPTION\n2.1  failed  a\n2.1  failed  b\n2.1  failed  c", stderr: "2.1: a broke\n2.1: b broke\n" };
  expect(evalsResult(ran).failures).toEqual(["2.1 a\n    why: a broke", "2.1 b\n    why: b broke", "2.1 c\n    why: a broke"]);
});

// spec: cli-test-test-1.9, cli-test-test-1.12
unit("test runs the specs' evals with the project's eval command, graded, when the project configures one", async () => {
  const root = tempDir();
  files(root, { ".gg.yaml": "eval: make eval\n", "specs/a.md": "# a\n\n## 2. evals\n- 2.1 does a\n" });
  const prompts: string[] = [];
  const run: Run = async (command, args, _cwd, _onStdout, _env, input) => {
    prompts.push(`${command} ${args.join(" ")}: ${input}`);
    return ok("did a");
  };
  const agent: Agent = async () => ({ failure: undefined, output: "passed" });
  const out = sink();
  expect(await test(run, root, ["evals"], out.write, clock(1000), undefined, { agent, model: undefined, agentDir: undefined })).toBe(0);
  expect(prompts).toEqual(["sh -c make eval: does a"]);
  expect(out.text()).toContain("⏺ evals  running 1 evals\n⏺ evals  2.1 does a passed (1.0s)\n");
  expect(out.text()).toEndWith("Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed.\n");
});

unit("test fails the evals when the project's config cannot be read", async () => {
  const root = tempDir();
  files(root, { ".gg.yaml": "eval: [1]\n" });
  const out = sink();
  expect(await test(fakeRun({}).run, root, ["evals"], out.write)).toBe(1);
  expect(out.text()).toContain("⏺ evals  running 0 evals\n");
  expect(out.text()).toContain("eval is not a command");
});
