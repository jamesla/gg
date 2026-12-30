// The evals of a project's specs, as `gg test` runs them: each item of every spec file's evals
// section is a prompt to an agent of the pi sdk in the project, never an eval harness of the
// project's own, with GG_EVAL set, so the project answers from its stubs; then gg's agent
// grades it, seeing every call, result and reply of the run, in full, and says whether it
// passed and, if not, why. An eval that used more tokens than the configured limit fails.
// The evals run in parallel; each is named by its spec and number, as bdd tags name items.
// spec: cli-test-test-1.9, cli-test-test-1.10, cli-test-test-1.11, cli-test-test-1.12, cli-test-test-1.13, cli-test-test-1.14, cli-test-test-1.16

import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";

import type { Agent, Watcher } from "../agent/agent";
import { type Config, DEFAULT_EVAL_TOKENS } from "../config/config";
import { GENERATE_PROTECTS, PLAN_PROTECTS } from "../hook/hook";
import { outline, PATH_SEPARATOR } from "../plan/fixes";
import { read, specs } from "../state/lock";
import { EVAL_ENV, GRADE_INTRO } from "../stub/stub";
import { GG_BIN } from "./run";
import type { Result } from "./test";

/** What ends the text of an eval item marked stubbed. spec: cli-test-test-1.5, cli-test-test-1.18 */
export const STUBBED_EVAL = " # stubbed";

/** An item of the evals section of a spec file. */
export interface SpecEval {
  /** The spec file, relative to the project root. */
  file: string;
  number: string;
  /** Its id, as bdd tags name items: the spec's name, its path under `specs/` joined with `-`, then its number. spec: cli-test-test-1.16 */
  id: string;
  /** The item's text, without its mark: what the eval checks. */
  description: string;
  /** Marked stubbed: its text ends with ` # stubbed`. spec: cli-test-test-1.18 */
  stubbed: boolean;
}

/** The heading of a spec file's evals section, e.g. `2. evals`. */
const EVALS_HEADING = /^(?:\d+\.\s*)?evals$/i;

/** The text of an item, from its first line: what follows its number. */
function textOf(line: string, number: string): string {
  const start = line.trim().replace(/^[-*+]\s+/, "");
  return start.slice(number.length).replace(/^\.?\s*/, "").trim();
}

/** The name of the spec `file`: its path under `specs/`, without `.md`, joined with `-`. */
export function specName(file: string): string {
  return file.replace(/^(\.\/)?specs\//, "").replace(/\.md$/, "").split("/").join("-");
}

/**
 * Each item of the evals section of every spec file of the project `root`, files in order of
 * their path, or only of the spec file `only`. spec: cli-test-test-1.9, cli-test-test-1.16, cli-test-test-1.18
 */
export function specEvals(root: string, only?: string): SpecEval[] {
  const files = only === undefined ? specs(root) : [only];
  return files.flatMap((file) =>
    outline(read(join(root, file)) ?? "")
      .filter(({ path }) => path.split(PATH_SEPARATOR).some((part) => EVALS_HEADING.test(part.trim())))
      .map(({ number, body }) => {
        const text = textOf(body[0] ?? "", number);
        const stubbed = text.endsWith(STUBBED_EVAL);
        return { file, number, id: `${specName(file)}-${number}`, description: stubbed ? text.slice(0, -STUBBED_EVAL.length).trim() : text, stubbed };
      }),
  );
}

/** The evals data of a project: the prompt each eval item is run on. spec: cli-test-test-1.20, cli-plan-plan-1.24 */
export const EVALS_DATA = "tests/evals/evals.json";

/** An eval of the evals data: the item it is for, by its id, and the prompt it is run on. */
export interface EvalData {
  id?: unknown;
  spec?: unknown;
  prompt?: unknown;
}

/** The evals of the evals data of the project `root`, and the rest of what it holds: none when it has none gg can read. */
export function readEvalsData(root: string): { data: Record<string, unknown>; evals: EvalData[] } {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(join(root, EVALS_DATA), "utf8"));
  } catch {
    return { data: {}, evals: [] }; // No data gg can read: it gives no prompts.
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { data: {}, evals: [] };
  }
  const { evals } = data as { evals?: unknown };
  const found = (Array.isArray(evals) ? evals : []).filter((each): each is EvalData => typeof each === "object" && each !== null);
  return { data: data as Record<string, unknown>, evals: found };
}

/**
 * The prompt the evals data of the project `root`, `tests/evals/evals.json`, gives each eval
 * item, by its id: each of its evals naming the item it is for in `spec`, with its `prompt`.
 * The first that names an item gives its prompt. spec: cli-test-test-1.20
 */
export function evalPrompts(root: string): Map<string, string> {
  const prompts = new Map<string, string>();
  for (const { spec, prompt } of readEvalsData(root).evals) {
    if (typeof spec === "string" && typeof prompt === "string" && !prompts.has(spec)) {
      prompts.set(spec, prompt);
    }
  }
  return prompts;
}

/** What runs and grades the evals: gg's agent, the model the environment names and where pi keeps its settings. */
export interface Grader {
  agent: Agent;
  model: string | undefined;
  agentDir: string | undefined;
}

/** How an eval was graded: whether it passed and, if not, why. */
export interface Verdict {
  passed: boolean;
  why?: string;
}

/** What the grader is told to end its reply with. */
const VERDICT_FORMAT = "End your reply with one line that is only `passed`, or `failed: <why it failed, in one sentence>`.";

/** The verdict the grader's reply ends with: its last line, `passed` or `failed: <why>`. */
export function verdict(output: string): Verdict | undefined {
  const last = output.trim().split("\n").pop()?.trim().replace(/^`|`$/g, "") ?? "";
  const found = /^(passed|failed)\.?(?::\s*(.*))?$/i.exec(last);
  if (!found) {
    return undefined;
  }
  const why = found[2]?.trim();
  return (found[1] ?? "").toLowerCase() === "passed" ? { passed: true } : { passed: false, ...(why ? { why } : {}) };
}

/** The hook the grader's reply has to pass: it ends with a verdict. */
export function verdictRejects(output: string): string | undefined {
  return verdict(output) === undefined ? `Your reply has no verdict. ${VERDICT_FORMAT}` : undefined;
}

/** How the eval agent's run went: every call, result and reply, in order, why it failed, if it did, and the tokens it used. */
export interface EvalRun {
  transcript: string[];
  failure: string | undefined;
  tokens: number;
}

/**
 * What the grader is asked: to check the run against the eval's item, not the prompt it was
 * run on, on every call, result and reply of the run, in full.
 * spec: cli-test-test-1.11, cli-test-test-1.22
 */
export function gradePrompt(found: SpecEval, prompt: string, ran: EvalRun): string {
  const how = ran.failure === undefined ? "ran to its end" : `failed: ${ran.failure}`;
  return [
    `${GRADE_INTRO} of the project in this directory. Change nothing.`,
    "",
    `Eval: ${found.id} ${found.description}`,
    `It is item ${found.number} of the evals section of ${found.file}.`,
    "",
    `An agent was given this prompt in the project, and ${how}:`,
    "",
    "<prompt>",
    prompt,
    "</prompt>",
    "",
    "This is everything the run did, in full: every call, result and reply of the run, in order.",
    "",
    "<run>",
    ...ran.transcript,
    "</run>",
    "",
    `Decide whether the run shows what the eval item says: check it against the item, not the prompt. ${VERDICT_FORMAT}`,
  ].join("\n");
}

/** The grader works on its own: nothing it does is shown. */
const QUIET: Watcher = { thinking: () => {}, tool: () => {}, says: () => {} };

/** The agent's settings of the configured model: the one the environment names, else the config's, and how hard it thinks. */
function modelOf(grader: Grader, config: Config) {
  return { model: grader.model ?? config.model, ...(config.thinking === undefined ? {} : { thinking: config.thinking }), agentDir: grader.agentDir };
}

/** Grades the run `ran`, on `prompt`, of the eval `found`. spec: cli-test-test-1.12, cli-test-test-1.22 */
export async function grade(root: string, found: SpecEval, prompt: string, ran: EvalRun, grader: Grader, config: Config): Promise<Verdict> {
  const done = await grader.agent({ cwd: root, prompt: gradePrompt(found, prompt, ran), ...modelOf(grader, config), protects: PLAN_PROTECTS, check: verdictRejects }, QUIET);
  if (done.failure !== undefined) {
    return { passed: false, why: `it could not be graded: ${done.failure}` };
  }
  return verdict(done.output) ?? { passed: false, why: "the grader gave no verdict" };
}

/**
 * Runs `prompt` with an agent of the pi sdk in the project `root`, its commands given `env`
 * and GG_EVAL, without the GG_BIN gg inherited, so they run the gg built from the project,
 * keeping every call, result and reply. spec: cli-test-test-1.7, cli-test-test-1.9, cli-test-test-1.11, cli-test-test-1.17
 */
export async function runEval(root: string, prompt: string, env: Record<string, string>, grader: Grader, config: Config): Promise<EvalRun> {
  const transcript: string[] = [];
  const watcher: Watcher = {
    thinking: () => {},
    tool: (name, input) => transcript.push(`call ${name} ${JSON.stringify(input)}`),
    result: (name, output) => transcript.push(`result of ${name}: ${output}`),
    says: (text) => transcript.push(`reply: ${text}`),
  };
  const task = { cwd: root, prompt, ...modelOf(grader, config), protects: GENERATE_PROTECTS, env: { ...env, [GG_BIN]: "", [EVAL_ENV]: "1" } };
  const done = await grader.agent(task, watcher);
  return { transcript, failure: done.failure, tokens: done.tokens ?? 0 };
}

/** How the evals are shown: what shows progress, and the time. */
export interface Runner {
  say: (text: string) => void;
  /** Shows, under an eval's progress line, why it failed. spec: cli-test-test-1.1, cli-test-test-1.4 */
  detail?: (lines: string[]) => void;
  /** The time now, in milliseconds. */
  now: () => number;
  /** Seconds since a time, as gg shows a duration. */
  since: (start: number) => string;
  /** The variables the eval agent's commands run with. */
  env: Record<string, string>;
  /** How many evals run at once, as the config allows; by default as many as the machine runs in parallel, at least 2. spec: cli-test-test-1.14, config-config-1.5 */
  parallel?: number;
}

/** Why an eval failed, when its grader did not say. */
export const NO_REASON = "the grader gave no reason";

/** How an eval ended: its verdict, and its progress line, which shows how long it took and the tokens it used. spec: cli-test-test-1.1 */
interface Outcome {
  verdict: Verdict;
  line: string;
}

/**
 * Runs the eval `found` on its prompt with the eval agent, then has `grader` grade it, unless
 * it used more tokens than the configured limit. spec: cli-test-test-1.15, cli-test-test-1.20, config-config-3.4
 */
async function runOne(root: string, found: SpecEval, prompt: string, config: Config, runner: Runner, grader: Grader | undefined): Promise<Outcome> {
  const start = runner.now();
  const name = `${found.id} ${found.description}`;
  let graded: Verdict;
  let tokens = 0;
  if (grader === undefined) {
    graded = { passed: false, why: "gg has no agent to run it with" };
  } else {
    const ran = await runEval(root, prompt, runner.env, grader, config);
    tokens = ran.tokens;
    const limit = config.evalTokens ?? DEFAULT_EVAL_TOKENS;
    graded = ran.tokens > limit ? { passed: false, why: `it used ${ran.tokens} tokens, more than the limit of ${limit} tokens` } : await grade(root, found, prompt, ran, grader, config);
  }
  return { verdict: graded, line: `${name} ${graded.passed ? "passed" : "failed"} (${runner.since(start)}, ${tokens} tokens)` };
}

/**
 * Runs each eval of the specs of the project `root`, or only the eval of the id `only`, as a
 * prompt to the eval agent, in parallel, then has `grader` grade each, showing each, in the
 * order of the specs, once it and those before it have ended. Each eval that failed is listed
 * by its id with why, even when another shares its number.
 * spec: cli-test-test-1.9, cli-test-test-1.10, cli-test-test-1.12, cli-test-test-1.13, cli-test-test-1.14, cli-test-test-3.5
 */
export async function runGraded(root: string, config: Config, runner: Runner, grader: Grader | undefined, only?: string): Promise<Result> {
  const result: Result = { suite: "evals", passed: 0, failed: 0, failures: [], stubbed: [] };
  const evals = specEvals(root).filter((found) => only === undefined || found.id === only);
  runner.say(`running ${evals.length} evals`);
  const prompts = evalPrompts(root);
  const outcomes: (Outcome | undefined)[] = evals.map(() => undefined);
  let shown = 0;
  const show = () => {
    for (let outcome = outcomes[shown]; outcome !== undefined; outcome = outcomes[++shown]) {
      runner.say(outcome.line);
      if (!outcome.verdict.passed) {
        runner.detail?.([outcome.verdict.why ?? NO_REASON]);
      }
    }
  };
  let next = 0;
  const worker = async () => {
    while (next < evals.length) {
      const at = next++;
      const found = evals[at] as SpecEval;
      outcomes[at] = await runOne(root, found, prompts.get(found.id) ?? found.description, config, runner, grader);
      show();
    }
  };
  const parallel = runner.parallel ?? Math.max(2, availableParallelism());
  await Promise.all(Array.from({ length: Math.min(parallel, evals.length) }, worker));
  evals.forEach((found, at) => {
    const outcome = outcomes[at] as Outcome;
    const name = `${found.id} ${found.description}`;
    if (found.stubbed) {
      result.stubbed?.push(name);
    }
    if (outcome.verdict.passed) {
      result.passed++;
    } else {
      result.failed++;
      result.failures.push(`${name}${outcome.verdict.why === undefined ? "" : `\n    why: ${outcome.verdict.why}`}`);
    }
  });
  return result;
}
