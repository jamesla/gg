// spec: cli-test-test-1.1, cli-test-test-1.2, cli-test-test-3.2, cli-test-test-3.3, specs-1.4
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope } from "@cucumber/messages";
import { featureFiles, listScenarios, parseWorkerOutput, RESULT_PREFIX, runScenario, scenariosOf } from "./bdd.ts";
import { resultOf, runWorker, supportFiles } from "./bdd-worker.ts";

const FEATURE = `Feature: demo

  @demo-demo-1.1
  Scenario: passes
    Given a step that passes

  @demo-demo-1.2
  Scenario: fails
    Given a step that fails

  Rule: a rule
    @demo-demo-1.3
    Scenario Outline: greets <who>
      Given a step that passes

      Examples:
        | who |
        | ann |
        | bob |
`;

const STEPS = `import { Given } from "@cucumber/cucumber";
Given("a step that passes", () => {});
Given("a step that fails", () => { throw new Error("fails on purpose"); });
`;

function project(main = true): string {
  const root = mkdtempSync(join(tmpdir(), "gg-unit-bdd-"));
  mkdirSync(join(root, "tests", "bdd", "features", "demo"), { recursive: true });
  mkdirSync(join(root, "tests", "bdd", "steps"), { recursive: true });
  writeFileSync(join(root, "tests", "bdd", "features", "demo", "demo.feature"), FEATURE);
  writeFileSync(join(root, "tests", "bdd", "features", "notes.txt"), "");
  writeFileSync(join(root, "tests", "bdd", "steps", main ? "steps.ts" : "demo.steps.ts"), STEPS);
  writeFileSync(join(root, "tests", "bdd", "steps", "README.md"), "");
  if (main) writeFileSync(join(root, "tests", "bdd", "main.ts"), 'import "./steps/steps.ts";\n');
  return root;
}

test("lists each scenario with its line and tags", () => {
  const root = project();
  expect(featureFiles(root)).toEqual(["tests/bdd/features/demo/demo.feature"]);
  expect(featureFiles(mkdtempSync(join(tmpdir(), "gg-unit-bdd-")))).toEqual([]);
  expect(listScenarios(root).map((s) => [s.name, s.line, s.tags])).toEqual([
    ["passes", 4, ["demo-demo-1.1"]],
    ["fails", 8, ["demo-demo-1.2"]],
    ["greets ann", 18, ["demo-demo-1.3"]],
    ["greets bob", 19, ["demo-demo-1.3"]],
  ]);
  expect(scenariosOf("f.feature", "")).toEqual([]);
});

test("reads a worker's result", () => {
  expect(parseWorkerOutput(`noise\n${RESULT_PREFIX}{"ok":true}\n`)).toEqual({ ok: true });
  expect(parseWorkerOutput("crashed\n")).toEqual({ ok: false, message: "crashed" });
  expect(parseWorkerOutput("")).toEqual({ ok: false, message: "the scenario did not run" });
});

test("finds the support code", () => {
  const root = project();
  expect(supportFiles(root)).toEqual([join(root, "tests", "bdd", "main.ts")]);
  const bare = project(false);
  expect(supportFiles(bare)).toEqual([join(bare, "tests", "bdd", "steps", "demo.steps.ts")]);
  expect(supportFiles(mkdtempSync(join(tmpdir(), "gg-unit-bdd-")))).toEqual([]);
});

test("folds cucumber's messages into a result", () => {
  const base: Envelope[] = [
    { pickle: { id: "p", steps: [{ id: "s", text: "a step" }] } } as any,
    { testCase: { id: "t", testSteps: [{ id: "ts", pickleStepId: "s" }, { id: "hook" }, { id: "lost", pickleStepId: "zz" }] } } as any,
  ];
  const step = (id: string, status: string, message?: string) =>
    ({ testStepFinished: { testStepId: id, testStepResult: { status, message } } }) as any;
  expect(resultOf(base)).toEqual({ ok: false, message: "no scenario ran" });
  expect(resultOf([...base, step("ts", "PASSED"), step("hook", "SKIPPED")])).toEqual({ ok: true });
  expect(resultOf([...base, step("ts", "FAILED", " boom ")])).toEqual({ ok: false, step: "a step", message: "boom" });
  expect(resultOf([...base, step("ts", "UNDEFINED")])).toEqual({ ok: false, step: "a step", message: "the step is undefined" });
  expect(resultOf([...base, step("hook", "PENDING")])).toEqual({ ok: false, step: "a hook", message: "the step is pending" });
  expect(resultOf([...base, step("lost", "AMBIGUOUS")])).toEqual({ ok: false, step: "a step", message: "ambiguous" });
});

test("runs one scenario in process", async () => {
  const root = project();
  let out = "";
  await runWorker(root, "tests/bdd/features/demo/demo.feature:8", (t) => (out += t));
  expect(parseWorkerOutput(out)).toMatchObject({ ok: false, step: "a step that fails" });
  out = "";
  await runWorker(root, "tests/bdd/features/missing.feature", (t) => (out += t));
  expect(parseWorkerOutput(out).ok).toBe(false);
});

test("runs a scenario in a gg worker process", async () => {
  const root = project();
  const gg = [process.execPath, join(import.meta.dir, "..", "main.ts")];
  const [passes, fails] = listScenarios(root);
  expect(await runScenario(root, passes!, gg)).toEqual({ ok: true });
  expect((await runScenario(root, fails!, gg)).message).toContain("fails on purpose");
  expect((await runScenario(root, passes!)).ok).toBe(false);
}, 30_000);
