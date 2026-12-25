import { expect, test as unit } from "bun:test";
import { writeFileSync } from "node:fs";

import { sink, tempDir } from "../../tests/unit/helpers";
import type { Ran, Run } from "./run";
import { bddResult, evalsResult, report, test, unitResult } from "./test";

const ok = (stdout: string, stderr = ""): Ran => ({ code: 0, stdout, stderr });

unit("unitResult counts bun test's passes and failures and names each failure", () => {
  const stderr = "a.test.ts:\n(pass) adds [0.03ms]\nerror: no\n(fail) subs [0.12ms]\n(fail) divides\n\n 1 pass\n 2 fail\n";
  expect(unitResult({ code: 1, stdout: "", stderr })).toEqual({ suite: "unit", passed: 1, failed: 2, failures: ["subs", "divides"] });
  expect(unitResult(ok(""))).toEqual({ suite: "unit", passed: 0, failed: 0, failures: [] });
});

unit("bddResult counts the scenarios whose every step passed and names the others by feature", () => {
  const step = (status: string) => ({ result: { status } });
  const report = [
    { uri: "b.feature", elements: [{ name: "fails", type: "scenario", steps: [step("passed"), step("failed")] }] },
    {
      uri: "a.feature",
      elements: [
        { name: "passes", type: "scenario", steps: [step("passed")] },
        { name: "undefined", type: "scenario", steps: [{}] },
        { name: "background", type: "background", steps: [step("failed")] },
        { name: "empty", type: "scenario" },
      ],
    },
    { uri: "c.feature" },
  ];
  expect(bddResult(JSON.stringify(report))).toEqual({
    suite: "bdd",
    passed: 2,
    failed: 2,
    failures: ["a.feature: undefined", "b.feature: fails"],
  });
  expect(bddResult("")).toEqual({ suite: "bdd", passed: 0, failed: 0, failures: [] });
  expect(bddResult("{}")).toEqual({ suite: "bdd", passed: 0, failed: 0, failures: [] });
});

unit("evalsResult reads the eval harness's table", () => {
  const stdout = "2.1 failed  before the table\nEVAL  RESULT  DESCRIPTION\n2.1   failed  verifies a\n2.2   passed  verifies b\n";
  expect(evalsResult(ok(stdout))).toEqual({ suite: "evals", passed: 1, failed: 1, failures: ["2.1 verifies a"] });
  expect(evalsResult(ok("no table"))).toEqual({ suite: "evals", passed: 0, failed: 0, failures: [] });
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

/** A run of the suites: each command answers as `answers` says, and writes cucumber's report. */
function fakeRun(answers: Record<string, Ran>, cucumber = ""): { run: Run; ran: string[] } {
  const ran: string[] = [];
  const run: Run = async (command, args, cwd) => {
    ran.push(`${cwd}: ${command} ${args.slice(0, 2).join(" ")}`);
    const format = args[3];
    if (format !== undefined && cucumber !== "") {
      writeFileSync(format.slice("json:".length), cucumber);
    }
    return answers[args[0] as string] ?? ok("");
  };
  return { run, ran };
}

unit("test runs every suite in the project, in order, and succeeds when all pass", async () => {
  const root = tempDir();
  const cucumber = JSON.stringify([{ uri: "a.feature", elements: [{ name: "one", type: "scenario", steps: [{ result: { status: "passed" } }] }] }]);
  const { run, ran } = fakeRun({ test: ok("", " 2 pass\n 0 fail\n"), "src/test/evals.ts": ok("EVAL  RESULT  DESCRIPTION\n2.1  passed  a\n") }, cucumber);
  const out = sink();
  expect(await test(run, root, [], out.write)).toBe(0);
  expect(ran).toEqual([`${root}: bun test`, `${root}: bun x cucumber-js`, `${root}: bun src/test/evals.ts`]);
  expect(out.text()).toEndWith("Test: success. 3 of 3 suites passed, 4 tests passed, 0 failed.\n");
});

unit("test runs just the suites named, and fails a suite that fails without naming a test", async () => {
  const { run, ran } = fakeRun({
    test: { code: 1, stdout: "", stderr: " 1 pass\n 0 fail\ncoverage threshold not met\n" },
    "src/test/evals.ts": { code: null, stdout: "", stderr: "" },
  });
  const out = sink();
  expect(await test(run, "/p", ["evals", "unit"], out.write)).toBe(1);
  expect(ran).toEqual(["/p: bun test", "/p: bun src/test/evals.ts"]);
  expect(out.text()).toContain("  # unit\n  - `bun test` exited with 1: coverage threshold not met\n");
  expect(out.text()).toContain("  # evals\n  - `bun src/test/evals.ts` did not run\n");
  expect(out.text()).toEndWith("Test: failure. 0 of 2 suites passed, 1 tests passed, 0 failed.\n");
});

unit("test fails the bdds when cucumber leaves no report", async () => {
  const { run } = fakeRun({ x: { code: 1, stdout: "", stderr: "cucumber: no\n" } });
  const out = sink();
  expect(await test(run, "/p", ["bdd"], out.write)).toBe(1);
  expect(out.text()).toContain("  - `bun x cucumber-js --format json:");
  expect(out.text()).toContain("` exited with 1: cucumber: no\n");
});
