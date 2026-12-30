// The evals of a project's specs, as `gg test` runs them when the project configures an eval
// command (`eval` in .gg.yaml): each item of every spec file's evals section is run with that
// command, the item's text its prompt on stdin, then graded by gg's agent, which sees all the
// run wrote, in full, and says whether it passed and, if not, why.
// spec: cli-test-test-1.9, cli-test-test-1.10, cli-test-test-1.11, cli-test-test-1.12

import { join } from "node:path";

import type { Agent, Watcher } from "../agent/agent";
import type { Config } from "../config/config";
import { PLAN_PROTECTS } from "../hook/hook";
import { outline, PATH_SEPARATOR } from "../plan/fixes";
import { read, specs } from "../state/lock";
import type { Ran, Run } from "./run";
import type { Result } from "./test";

/** An item of the evals section of a spec file. */
export interface SpecEval {
  /** The spec file, relative to the project root. */
  file: string;
  number: string;
  /** The item's text: what the eval checks, and the prompt it runs with. */
  description: string;
}

/** The heading of a spec file's evals section, e.g. `2. evals`. */
const EVALS_HEADING = /^(?:\d+\.\s*)?evals$/i;

/** The text of an item, from its first line: what follows its number. */
function textOf(line: string, number: string): string {
  const start = line.trim().replace(/^[-*+]\s+/, "");
  return start.slice(number.length).replace(/^\.?\s*/, "").trim();
}

/**
 * Each item of the evals section of every spec file of the project `root`, files in order of
 * their path, or only of the spec file `only`. spec: cli-test-test-1.9
 */
export function specEvals(root: string, only?: string): SpecEval[] {
  const files = only === undefined ? specs(root) : [only];
  return files.flatMap((file) =>
    outline(read(join(root, file)) ?? "")
      .filter(({ path }) => path.split(PATH_SEPARATOR).some((part) => EVALS_HEADING.test(part.trim())))
      .map(({ number, body }) => ({ file, number, description: textOf(body[0] ?? "", number) })),
  );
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
 * What the grader is asked: to grade the eval on all the run of it wrote, every call, result
 * and reply, in full. spec: cli-test-test-1.11
 */
export function gradePrompt(found: SpecEval, command: string, ran: Ran): string {
  const how = ran.code === null ? "could not be run" : `exited with ${ran.code}`;
  return [
    "Grade an eval of the project in this directory. Change nothing.",
    "",
    `Eval: ${found.file} ${found.number} ${found.description}`,
    "",
    `The eval ran \`${command}\` with the eval's text as its prompt on stdin, and ${how}. This is everything it wrote, in full: every call, result and reply of the run.`,
    "",
    "<stdout>",
    ran.stdout,
    "</stdout>",
    "<stderr>",
    ran.stderr,
    "</stderr>",
    "",
    `Decide whether the run shows what the eval says. ${VERDICT_FORMAT}`,
  ].join("\n");
}

/** The grader works on its own: nothing it does is shown. */
const QUIET: Watcher = { thinking: () => {}, tool: () => {}, says: () => {} };

/** Grades the run `ran` of the eval `found`. spec: cli-test-test-1.12 */
export async function grade(root: string, found: SpecEval, command: string, ran: Ran, grader: Grader, config: Config): Promise<Verdict> {
  const done = await grader.agent(
    {
      cwd: root,
      prompt: gradePrompt(found, command, ran),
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
}

/**
 * Runs each eval of the specs of the project `root`, or only of the spec file `only`, with the
 * eval command `command`, then has `grader` grade it, showing each as it ends. Each eval that
 * failed is listed with why, even when another shares its number. spec: cli-test-test-1.9, cli-test-test-1.10, cli-test-test-1.12
 */
export async function runGraded(root: string, command: string, config: Config, runner: Runner, grader: Grader | undefined, only?: string): Promise<Result> {
  const result: Result = { suite: "evals", passed: 0, failed: 0, failures: [], stubbed: [] };
  const evals = specEvals(root, only);
  runner.say(`running ${evals.length} evals`);
  for (const found of evals) {
    const start = runner.now();
    const ran = await runner.run("sh", ["-c", command], root, undefined, runner.env, found.description);
    const graded: Verdict = grader === undefined ? { passed: false, why: "gg has no agent to grade it with" } : await grade(root, found, command, ran, grader, config);
    runner.say(`${found.number} ${found.description} ${graded.passed ? "passed" : "failed"} (${runner.since(start)})`);
    if (graded.passed) {
      result.passed++;
    } else {
      result.failed++;
      result.failures.push(`${found.number} ${found.description}${graded.why === undefined ? "" : `\n    why: ${graded.why}`}`);
    }
  }
  return result;
}
