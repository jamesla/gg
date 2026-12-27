import { expect, test as unit } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { sink, tempDir } from "../../tests/unit/helpers";
import type { Ran, Run } from "./run";
import { BddProgress, EvalsProgress, evalsResult, lineFeed, report, test, unitResult } from "./test";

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
  expect(evalsResult(ok(stdout))).toEqual({ suite: "evals", passed: 1, failed: 1, failures: ["2.1 verifies a"] });
  expect(evalsResult(ok("no table"))).toEqual({ suite: "evals", passed: 0, failed: 0, failures: [] });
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
  expect(followed.result).toEqual({ suite: "bdd", passed: 2, failed: 2, failures: ["b.feature: fails", "a.feature: undefined"] });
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
    ran.push(`${cwd}: ${command} ${args.slice(0, 2).join(" ")}`);
    const format = args[3];
    if (format !== undefined && cucumber.length > 0) {
      writeFileSync(format.slice("message:".length), `${cucumber.join("\n")}\n`);
      await Bun.sleep(wait);
    }
    const answer = answers[args[0] as string] ?? ok("");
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
  expect(ran).toEqual([`${root}: bun test`, `${root}: bun x cucumber-js`, `${root}: bun src/test/evals.ts`]);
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
  const { run } = fakeRun({ x: { code: 1, stdout: "", stderr: "cucumber: no\n" } });
  const out = sink();
  expect(await test(run, "/p", ["bdd"], out.write)).toBe(1);
  expect(out.text()).toContain("⏺ bdd    running 0 features\n");
  expect(out.text()).toContain("  - `bun x cucumber-js --format message:");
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
