// spec: cli-test-test-1.1, cli-test-test-3.1, config-config-3.4
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Agent } from "../agent/agent.ts";
import { describe, gradePrompt, isStubbed, parseGrade, readEvals, runEval, runPrompt, type Eval } from "./evals.ts";

const EVAL: Eval = { id: 1, spec: "demo-demo-2.1", prompt: "Show that demo says hello." };

function fakeAgent(tokens: number, fail = false): Agent {
  return {
    async prompt(text) {
      if (fail) throw new Error("model down");
      this.transcript.push(`user: ${text}`);
      return "done";
    },
    tokens,
    transcript: [],
    dispose() {},
  };
}

test("reads evals", () => {
  const root = mkdtempSync(join(tmpdir(), "gg-unit-evals-"));
  expect(readEvals(root)).toEqual([]);
  mkdirSync(join(root, "tests", "evals"), { recursive: true });
  writeFileSync(join(root, "tests", "evals", "evals.json"), "{}");
  expect(readEvals(root)).toEqual([]);
  writeFileSync(join(root, "tests", "evals", "evals.json"), JSON.stringify({ evals: [EVAL] }));
  expect(readEvals(root)).toEqual([EVAL]);
});

test("describes and marks evals", () => {
  expect(isStubbed(EVAL)).toBe(false);
  expect(isStubbed({ ...EVAL, prompt: "x # stubbed" })).toBe(true);
  expect(describe({ ...EVAL, prompt: "x # stubbed" })).toBe("x");
  expect(describe({ ...EVAL, prompt: "a".repeat(70) })).toBe(`${"a".repeat(60)}…`);
  expect(runPrompt(EVAL)).toContain(EVAL.prompt);
  expect(runPrompt(EVAL)).toContain("Show each pass condition directly");
  expect(gradePrompt(EVAL, ["a", "b"])).toContain("a\nb");
});

test("reads grades", () => {
  expect(parseGrade("passed")).toEqual({ ok: true });
  expect(parseGrade("failed: no hello")).toEqual({ ok: false, why: "no hello" });
  expect(parseGrade("failed")).toEqual({ ok: false, why: "the grader failed it" });
  expect(parseGrade("maybe")).toEqual({ ok: false, why: "the grader gave no verdict: maybe" });
});

test("runs, grades and limits an eval's tokens", async () => {
  const grade = (text: string) => async () => ({ text, tokens: 2 });
  expect(await runEval(EVAL, 100, { agent: async () => fakeAgent(10), grade: grade("passed") })).toMatchObject({ ok: true, tokens: 12 });
  expect(await runEval(EVAL, 100, { agent: async () => fakeAgent(10), grade: grade("failed: no") })).toMatchObject({ ok: false, why: "no" });
  expect(await runEval(EVAL, 5, { agent: async () => fakeAgent(10), grade: grade("passed") })).toMatchObject({
    ok: false,
    why: "used 12 tokens, over the limit of 5",
  });
  expect(await runEval(EVAL, 5, { agent: async () => fakeAgent(0, true), grade: grade("passed") })).toMatchObject({ ok: false, why: "model down" });
  expect(
    await runEval(EVAL, 5, {
      agent: async () => fakeAgent(0),
      grade: () => Promise.reject("odd"),
    }),
  ).toMatchObject({ ok: false, why: "odd" });
});
