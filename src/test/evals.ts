// The evals suite: each eval of tests/evals/evals.json, carried out by an agent, then graded.
// spec: cli-test-test-1.1, cli-test-test-3.1, cli-test-test-3.3, config-config-3.4
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Agent } from "../agent/agent.ts";
import type { Completion } from "../model/model.ts";

export const EVALS_FILE = "tests/evals/evals.json";
/** An eval whose result depends on how a stubbed endpoint would really behave ends with this. */
export const STUBBED_MARK = " # stubbed";

export interface Eval {
  id: number;
  spec: string;
  prompt: string;
}

export interface EvalResult {
  ok: boolean;
  why?: string;
  tokens: number;
  ms: number;
}

export function readEvals(root: string): Eval[] {
  const file = join(root, EVALS_FILE);
  if (!existsSync(file)) return [];
  return ((JSON.parse(readFileSync(file, "utf8")) as { evals?: Eval[] }).evals ?? []) as Eval[];
}

export function isStubbed(e: Eval): boolean {
  return e.prompt.trimEnd().endsWith(STUBBED_MARK.trim());
}

/** A one line description of an eval: the start of its prompt. */
export function describe(e: Eval, width = 60): string {
  const text = e.prompt.replace(/\s*# stubbed\s*$/, "").split("\n")[0]!.trim();
  return text.length > width ? `${text.slice(0, width).trimEnd()}…` : text;
}

export const GRADER_SYSTEM = `You grade an eval of a software project: given the eval and the transcript of an agent carrying it out,
decide whether what the transcript shows meets the eval's pass condition.
Reply \`passed\`, or \`failed: <why, in one line>\`.`;

export function runPrompt(e: Eval): string {
  return `Carry out this eval of the project (${e.spec}), running the commands it needs, and report what you observed.
Never touch a real model endpoint: use only the stubs the eval names.
Be brief: run as few commands as you can, chaining them with \`;\` or \`&&\`, and keep their output short.
Show each pass condition directly in command output, e.g. grep a file for the value it must hold rather than only listing the file.

${e.prompt}`;
}

export function gradePrompt(e: Eval, transcript: string[]): string {
  return `The eval (${e.spec}):

${e.prompt}

The transcript:

${transcript.join("\n").slice(-20000)}`;
}

/** Reads the grader's verdict. */
export function parseGrade(reply: string): { ok: boolean; why?: string } {
  const lines = reply.split("\n").map((l) => l.trim());
  const failed = lines.find((l) => /^failed\b/i.test(l));
  if (failed !== undefined) return { ok: false, why: failed.replace(/^failed\b:?\s*/i, "") || "the grader failed it" };
  if (lines.some((l) => /^passed\b/i.test(l))) return { ok: true };
  return { ok: false, why: `the grader gave no verdict: ${lines.join(" ").slice(0, 200)}` };
}

export interface EvalDeps {
  agent: () => Promise<Agent>;
  grade: (system: string, prompt: string) => Promise<Completion>;
}

export async function runEval(e: Eval, limit: number, deps: EvalDeps): Promise<EvalResult> {
  const start = Date.now();
  const agent = await deps.agent();
  let tokens = 0;
  try {
    await agent.prompt(runPrompt(e));
    tokens = agent.tokens;
    const grade = await deps.grade(GRADER_SYSTEM, gradePrompt(e, agent.transcript));
    tokens += grade.tokens;
    const verdict = parseGrade(grade.text);
    if (verdict.ok && tokens > limit) {
      return { ok: false, why: `used ${tokens} tokens, over the limit of ${limit}`, tokens, ms: Date.now() - start };
    }
    return { ...verdict, tokens, ms: Date.now() - start };
  } catch (error) {
    return { ok: false, why: error instanceof Error ? error.message : String(error), tokens, ms: Date.now() - start };
  } finally {
    agent.dispose();
  }
}
