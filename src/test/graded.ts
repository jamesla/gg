// The evals of a project's specs, as `gg test` runs them: each item of every spec file's evals
// section is run with the project's eval command (`eval` in .gg.yaml), never with an eval
// harness of the project's own, then graded by gg's agent, which sees all the run wrote, in
// full, and says whether it passed and, if not, why. The evals run in parallel; each is
// named by its spec and number, as bdd tags name items.
// spec: cli-test-test-1.9, cli-test-test-1.10, cli-test-test-1.11, cli-test-test-1.12, cli-test-test-1.13, cli-test-test-1.14, cli-test-test-1.16

import { readdirSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";

import type { Agent, Watcher } from "../agent/agent";
import type { Config } from "../config/config";
import { PLAN_PROTECTS } from "../hook/hook";
import { outline, PATH_SEPARATOR } from "../plan/fixes";
import { read, specs } from "../state/lock";
import type { Ran, Run } from "./run";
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

/** The folders the evals data of a project is never in: what git, packages and builds leave. */
const NOT_DATA = new Set([".git", "node_modules", "result", "tmp", "coverage", ".direnv"]);

/** The evals data files of the project `root`, under `under`: each `evals/evals.json`, as agentskills.io keeps a skill's evals. */
function dataFiles(root: string, under = ""): string[] {
  let entries;
  try {
    entries = readdirSync(join(root, under), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = under === "" ? entry.name : `${under}/${entry.name}`;
    if (entry.isDirectory()) {
      return NOT_DATA.has(entry.name) ? [] : dataFiles(root, path);
    }
    return entry.name === "evals.json" && under.split("/").pop() === "evals" ? [path] : [];
  });
}

/**
 * The prompt the evals data of the project `root` gives each eval item, by its id: each eval
 * of every `evals/evals.json` naming the item it is for in `spec`, with its `prompt`. The
 * first that names an item gives its prompt. spec: cli-test-test-1.20
 */
export function evalPrompts(root: string): Map<string, string> {
  const prompts = new Map<string, string>();
  for (const file of dataFiles(root).sort()) {
    let evals: unknown;
    try {
      evals = (JSON.parse(readFileSync(join(root, file), "utf8")) as { evals?: unknown }).evals;
    } catch {
      continue; // Not data gg can read: it gives no prompts.
    }
    for (const each of Array.isArray(evals) ? evals : []) {
      const { spec, prompt } = (each ?? {}) as { spec?: unknown; prompt?: unknown };
      if (typeof spec === "string" && typeof prompt === "string" && !prompts.has(spec)) {
        prompts.set(spec, prompt);
      }
    }
  }
  return prompts;
}

/** What grades the evals: gg's agent, the model the environment names and where pi keeps its settings. */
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

/**
 * What the grader is asked: to check the run against the eval's item, not the prompt it was
 * run on, on all the run wrote, every call, result and reply, in full.
 * spec: cli-test-test-1.11, cli-test-test-1.22
 */
export function gradePrompt(found: SpecEval, prompt: string, command: string, ran: Ran): string {
  const how = ran.code === null ? "could not be run" : `exited with ${ran.code}`;
  return [
    "Grade an eval of the project in this directory. Change nothing.",
    "",
    `Eval: ${found.id} ${found.description}`,
    `It is item ${found.number} of the evals section of ${found.file}.`,
    "",
    `The eval ran \`${command}\` with this prompt on its stdin, and ${how}:`,
    "",
    "<prompt>",
    prompt,
    "</prompt>",
    "",
    "This is everything the run wrote, in full: every call, result and reply of the run.",
    "",
    "<stdout>",
    ran.stdout,
    "</stdout>",
    "<stderr>",
    ran.stderr,
    "</stderr>",
    "",
    `Decide whether the run shows what the eval item says: check it against the item, not the prompt. ${VERDICT_FORMAT}`,
  ].join("\n");
}

/** The grader works on its own: nothing it does is shown. */
const QUIET: Watcher = { thinking: () => {}, tool: () => {}, says: () => {} };

/** Grades the run `ran`, on `prompt`, of the eval `found`. spec: cli-test-test-1.12, cli-test-test-1.22 */
export async function grade(root: string, found: SpecEval, prompt: string, command: string, ran: Ran, grader: Grader, config: Config): Promise<Verdict> {
  const done = await grader.agent(
    {
      cwd: root,
      prompt: gradePrompt(found, prompt, command, ran),
      model: grader.model ?? config.model,
      ...(config.thinking === undefined ? {} : { thinking: config.thinking }),
      agentDir: grader.agentDir,
      protects: PLAN_PROTECTS,
      check: verdictRejects,
    },
    QUIET,
  );
  if (done.failure !== undefined) {
    return { passed: false, why: `it could not be graded: ${done.failure}` };
  }
  return verdict(done.output) ?? { passed: false, why: "the grader gave no verdict" };
}

/** The exit code with which the eval command declines to run an eval, e.g. of a disabled skill. spec: cli-test-test-1.17 */
export const DECLINED = 77;

/** The most tokens an eval may use. spec: cli-test-test-1.15 */
export const TOKEN_LIMIT = 1_000_000;

/** The variables that tell the eval command which spec and item it is running. spec: cli-test-test-1.21 */
export const EVAL_SPEC_ENV = "GG_EVAL_SPEC";
export const EVAL_ITEM_ENV = "GG_EVAL_ITEM";

/**
 * The tokens the eval command reports it used: its last line `tokens: <n>`, on stderr or
 * stdout; none when it reports none. spec: config-config-3.4, cli-test-test-1.15
 */
export function tokensUsed(ran: Ran): number | undefined {
  const reported = [...`${ran.stdout}\n${ran.stderr}`.matchAll(/^tokens: (\d+)\s*$/gm)];
  const last = reported[reported.length - 1];
  return last === undefined ? undefined : Number(last[1]);
}

/** How the evals are run and shown: what runs a program, what shows progress, and the time. */
export interface Runner {
  run: Run;
  say: (text: string) => void;
  /** The time now, in milliseconds. */
  now: () => number;
  /** Seconds since a time, as gg shows a duration. */
  since: (start: number) => string;
  /** The variables the eval command runs with. */
  env: Record<string, string>;
  /** How many evals run at once; by default as many as the machine runs in parallel, at least 2. */
  parallel?: number;
}

/** How an eval ended: graded, or skipped when the eval command declined it. */
type Outcome = { verdict: Verdict; line: string } | { skipped: true; line: string };

/** Why gg test cannot run the evals of a project with eval items and no eval command. spec: cli-test-test-1.19 */
export const NO_EVAL_COMMAND = "no eval command: set `eval` in .gg.yaml to the command that runs one eval prompt";

/**
 * Runs the eval `found` with the eval command `command`, on its prompt on stdin, telling it the
 * spec and item it runs, then has `grader` grade it, unless it declined or used more tokens
 * than the limit. spec: cli-test-test-1.15, cli-test-test-1.17, cli-test-test-1.20, cli-test-test-1.21
 */
async function runOne(root: string, found: SpecEval, prompt: string, command: string, config: Config, runner: Runner, grader: Grader | undefined): Promise<Outcome> {
  const start = runner.now();
  const env = { ...runner.env, [EVAL_SPEC_ENV]: found.file, [EVAL_ITEM_ENV]: found.id };
  const ran = await runner.run("sh", ["-c", command], root, undefined, env, prompt);
  const name = `${found.id} ${found.description}`;
  if (ran.code === DECLINED) {
    return { skipped: true, line: `${name} skipped (${runner.since(start)})` };
  }
  const tokens = tokensUsed(ran);
  let graded: Verdict;
  if (tokens !== undefined && tokens > TOKEN_LIMIT) {
    graded = { passed: false, why: `it used ${tokens} tokens, more than the limit of ${TOKEN_LIMIT} tokens` };
  } else if (grader === undefined) {
    graded = { passed: false, why: "gg has no agent to grade it with" };
  } else {
    graded = await grade(root, found, prompt, command, ran, grader, config);
  }
  return { verdict: graded, line: `${name} ${graded.passed ? "passed" : "failed"} (${runner.since(start)})` };
}

/**
 * Runs each eval of the specs of the project `root`, or only of the spec file `only`, with the
 * eval command `command`, in parallel, then has `grader` grade each, showing each, in the
 * order of the specs, once it and those before it have ended. Each eval that failed is listed
 * by its id with why, even when another shares its number; one the command declined is
 * neither passed nor failed. spec: cli-test-test-1.9, cli-test-test-1.10, cli-test-test-1.12, cli-test-test-1.14, cli-test-test-1.19
 */
export async function runGraded(root: string, command: string | undefined, config: Config, runner: Runner, grader: Grader | undefined, only?: string): Promise<Result> {
  const result: Result = { suite: "evals", passed: 0, failed: 0, failures: [], stubbed: [] };
  const evals = specEvals(root, only);
  runner.say(`running ${evals.length} evals`);
  if (evals.length === 0) {
    return result;
  }
  if (command === undefined) {
    return { ...result, failures: [NO_EVAL_COMMAND] };
  }
  const prompts = evalPrompts(root);
  const outcomes: (Outcome | undefined)[] = evals.map(() => undefined);
  let shown = 0;
  const show = () => {
    for (let outcome = outcomes[shown]; outcome !== undefined; outcome = outcomes[++shown]) {
      runner.say(outcome.line);
    }
  };
  let next = 0;
  const worker = async () => {
    while (next < evals.length) {
      const at = next++;
      const found = evals[at] as SpecEval;
      outcomes[at] = await runOne(root, found, prompts.get(found.id) ?? found.description, command, config, runner, grader);
      show();
    }
  };
  const parallel = runner.parallel ?? Math.max(2, availableParallelism());
  await Promise.all(Array.from({ length: Math.min(parallel, evals.length) }, worker));
  evals.forEach((found, at) => {
    const outcome = outcomes[at] as Outcome;
    if ("skipped" in outcome) {
      return;
    }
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
