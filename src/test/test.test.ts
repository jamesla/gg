// spec: cli-test-test-1.1, cli-test-test-1.3, cli-test-test-1.4, cli-test-test-3.1, cli-test-test-3.2, cli-test-test-3.3, cli-test-test-3.4
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { report, runTests, type TestDeps, type TestOptions } from "./test.ts";

function project(): string {
  const root = mkdtempSync(join(tmpdir(), "gg-unit-test-"));
  mkdirSync(join(root, "tests", "bdd", "features", "demo"), { recursive: true });
  mkdirSync(join(root, "tests", "evals"), { recursive: true });
  writeFileSync(
    join(root, "tests", "bdd", "features", "demo", "demo.feature"),
    "Feature: demo\n\n  @demo-demo-1.1 @stubbed\n  Scenario: says hello\n    Given a step\n\n  @demo-demo-1.2\n  Scenario: says bye\n    Given a step\n",
  );
  writeFileSync(
    join(root, "tests", "evals", "evals.json"),
    JSON.stringify({ evals: [{ id: 1, spec: "demo-demo-2.1", prompt: "Show hello. # stubbed" }, { id: 2, spec: "demo-demo-2.2", prompt: "Show bye." }] }),
  );
  return root;
}

const options = (o: Partial<TestOptions> = {}): TestOptions => ({ suites: ["unit", "bdd", "evals"], parallel: 4, evalTokens: 5000, ...o });

const passing: TestDeps = {
  unit: async () => ({ passed: 1, failed: [], ok: true, ms: 100 }),
  scenario: async () => ({ ok: true }),
  evaluate: async () => ({ ok: true, tokens: 3, ms: 1000 }),
};

test("runs every suite and reports success", async () => {
  const lines: string[] = [];
  const summary = await runTests(project(), options(), passing, (l) => lines.push(l));
  expect(lines.slice(0, 3)).toEqual(["⏺ unit   running", "⏺ bdd    running 1 features", "⏺ evals  running 2 evals"]);
  expect(lines).toContain("⏺ unit   passed  1 passed, 0 failed (0.1s)");
  expect(lines.some((l) => /^⏺ bdd    tests\/bdd\/features\/demo\/demo.feature passed \(\d+\.\ds\)$/.test(l))).toBe(true);
  expect(lines).toContain("⏺ evals  demo-demo-2.1 Show hello. passed (1.0s, 3 tokens)");
  expect(summary).toMatchObject({ ok: true, passed: 5, failed: 0 });
  const text = report(summary);
  expect(text).toContain("suite  result  passed  failed\nunit   passed  1       0\nbdd    passed  2       0\nevals  passed  2       0");
  expect(text).toContain("Warning: stubbed, may not be representative of the real endpoint.\n\n  # bdd\n  - tests/bdd/features/demo/demo.feature: says hello\n\n  # evals\n  - demo-demo-2.1 Show hello.");
  expect(text.endsWith("Test: success. 3 of 3 suites passed, 5 tests passed, 0 failed.")).toBe(true);
});

test("reports failures", async () => {
  const lines: string[] = [];
  const failing: TestDeps = {
    unit: async () => ({ passed: 1, failed: [{ name: "says bye", message: "expected bye\n\ngot hi" }], ok: false, ms: 10 }),
    scenario: async (_root, s) => (s.name === "says bye" ? { ok: false, step: "a step", message: "boom" } : { ok: false, message: "no step" }),
    evaluate: async () => ({ ok: false, why: "never said hello", tokens: 1, ms: 10 }),
  };
  const summary = await runTests(project(), options(), failing, (l) => lines.push(l));
  const out = lines.join("\n");
  expect(out).toContain("⏺ unit   failed  1 passed, 1 failed (0.0s)\n  ⎿ says bye\n    expected bye got hi");
  expect(out).toContain("  ⎿ says bye\n    a step\n    boom");
  expect(out).toContain("  ⎿ never said hello");
  const text = report(summary);
  expect(text).toContain("  # unit\n  - says bye");
  expect(text).toContain("  - tests/bdd/features/demo/demo.feature: says bye");
  expect(text).toContain("    why: never said hello");
  expect(text.endsWith("Test: failure. 0 of 3 suites passed, 1 tests passed, 5 failed.")).toBe(true);
  const quiet = await runTests(project(), options({ suites: ["unit"] }), {
    ...failing,
    unit: async () => ({ passed: 0, failed: [], ok: false, ms: 1 }),
    evaluate: async () => ({ ok: false, tokens: 0, ms: 1 }),
  }, () => {});
  expect(quiet.failed).toBe(1);
  const noWhy = await runTests(project(), options({ suites: ["evals"] }), { ...failing, evaluate: async () => ({ ok: false, tokens: 0, ms: 1 }) }, () => {});
  expect(report(noWhy)).toContain("why: failed");
});

test("runs only the chosen suites and spec items", async () => {
  const seen: string[] = [];
  const units: (Set<string> | undefined)[] = [];
  const deps: TestDeps = {
    unit: async (_root, ids) => {
      units.push(ids);
      return { passed: 0, failed: [], ok: true, ms: 1 };
    },
    scenario: async (_root, s) => {
      seen.push(s.name);
      return { ok: true };
    },
    evaluate: async (e) => {
      seen.push(e.spec);
      return { ok: true, tokens: 0, ms: 1 };
    },
  };
  const root = project();
  await runTests(root, options({ spec: "demo-demo-1.1" }), deps, () => {});
  expect(seen).toEqual(["says hello"]);
  seen.length = 0;
  await runTests(root, options({ ids: new Set(["demo-demo-1.2", "demo-demo-2.2"]) }), deps, () => {});
  expect(seen.sort()).toEqual(["demo-demo-2.2", "says bye"]);
  await runTests(root, options({ ids: new Set(["x"]), spec: "demo-demo-1.1" }), deps, () => {});
  await runTests(root, options({ ids: new Set(["demo-demo-1.1"]), spec: "demo-demo-1.1" }), deps, () => {});
  expect(units.map((u) => (u ? [...u] : undefined))).toEqual([["demo-demo-1.1"], ["demo-demo-1.2", "demo-demo-2.2"], [], ["demo-demo-1.1"]]);
  const lines: string[] = [];
  await runTests(root, options({ suites: ["evals"] }), deps, (l) => lines.push(l));
  expect(lines.some((l) => l.includes("unit") || l.includes("bdd"))).toBe(false);
});
