// spec: cli-plan-plan-1.6, cli-apply-apply-1.12, cli-apply-apply-1.14
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Agent } from "../agent/agent.ts";
import { parseSpec } from "../specs/specs.ts";
import { countTests, existingBdds, featureOf, gapsOf, stepPrompt, writeTests } from "./testgen.ts";

const SPEC = "# demo\n\n## 1. requirements\n- 1.1 says hello\n- 1.2 waves\n\n## 2. evals\n- 2.1 says hello when asked\n- 2.2 waves when asked\n";

function project(): string {
  const root = mkdtempSync(join(tmpdir(), "gg-unit-testgen-"));
  mkdirSync(join(root, "tests", "bdd", "features", "demo"), { recursive: true });
  mkdirSync(join(root, "tests", "bdd", "steps", "more"), { recursive: true });
  mkdirSync(join(root, "tests", "evals"), { recursive: true });
  writeFileSync(join(root, "tests", "bdd", "features", "demo", "demo.feature"), "Feature: demo\n\n  @demo-demo-1.1\n  Scenario: greets with goodbye\n    Given a step\n");
  writeFileSync(join(root, "tests", "bdd", "steps", "more", "a.steps.ts"), 'Given("a", () => {});\nWhen ("b", () => {});\n');
  writeFileSync(join(root, "tests", "bdd", "steps", "notes.md"), "Then(");
  writeFileSync(join(root, "tests", "evals", "evals.json"), JSON.stringify({ evals: [{ id: 1, spec: "demo-demo-2.1", prompt: "p" }] }));
  return root;
}

const items = parseSpec("specs/demo/demo.md", SPEC);

test("finds the planned items without bdds or evals", () => {
  const gaps = gapsOf(project(), items);
  expect(gaps.bdds.map((i) => i.number)).toEqual(["1.2"]);
  expect(gaps.evals.map((i) => i.number)).toEqual(["2.2"]);
  expect(featureOf("specs/cli/plan/plan.md")).toBe("tests/bdd/features/cli/plan/plan.feature");
});

test("prompts for each step", () => {
  const root = project();
  const gaps = gapsOf(root, items);
  const existing = existingBdds(root, items);
  expect(existing).toContain("greets with goodbye");
  const bdds = stepPrompt("bdds", items, gaps, existing);
  expect(bdds).toContain("demo-demo-1.2 (specs/demo/demo.md:5) waves");
  expect(bdds).toContain("greets with goodbye");
  expect(stepPrompt("bdds", [], { bdds: [], evals: [] }, "")).toContain("(none)");
  expect(stepPrompt("evals", items, gaps, existing)).toContain("demo-demo-2.2");
  expect(stepPrompt("evals", items, { bdds: [], evals: [] }, existing)).toContain("(none)");
  expect(stepPrompt("step definitions", items, gaps, existing)).toContain("step definitions");
});

test("counts bdds, evals and step definitions", () => {
  expect(countTests(project())).toEqual({ bdds: 1, evals: 1, steps: 2 });
  expect(countTests(mkdtempSync(join(tmpdir(), "gg-unit-testgen-")))).toEqual({ bdds: 0, evals: 0, steps: 0 });
});

test("prompts the agent through every step in order", async () => {
  const prompts: string[] = [];
  const agent = { prompt: async (t: string) => {
      prompts.push(t);
      return "";
    }, tokens: 0, transcript: [], dispose() {} } as unknown as Agent;
  const steps: string[] = [];
  await writeTests(project(), agent, items, (step, done) => steps.push(`${step}:${done}`));
  expect(steps).toEqual(["bdds:false", "bdds:true", "evals:false", "evals:true", "step definitions:false", "step definitions:true"]);
  expect(prompts).toHaveLength(3);
});
