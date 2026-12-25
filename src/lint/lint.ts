// `gg lint`: runs the lint skill with an agent of the pi sdk, lets the user accept or
// reject each fix it suggests, applies the accepted ones and updates the lockfile.

import { writeFileSync } from "node:fs";
import { join } from "node:path";

import featureTemplate from "./skill/feature.tpl" with { type: "text" };
import lintSchema from "./skill/schema.json" with { type: "text" };
import lintSkill from "./skill/SKILL.md" with { type: "text" };
import type { Agent } from "../agent/agent";
import { Log, type Write } from "../agent/log";
import { EXIT_FAILURE, EXIT_OK } from "../cli/exit";
import { instructions } from "../generate/generate";
import { LINT_PROTECTS, lintRejects } from "../hook/hook";
import * as lock from "../state/lock";
import * as lint from "./fixes";

/** The lint skill of this project, as gg was built: what `gg lint` runs. */
export const LINT_SKILL: string = lintSkill;
/** The schema of the lint skill's output, which the skill links to. */
// Imported as text, whatever the file holds.
export const LINT_SCHEMA = lintSchema as unknown as string;
/** The feature template the skill checks feature specs against, which the skill links to. */
export const LINT_FEATURE_TEMPLATE: string = featureTemplate;

/** A file of the skill as the agent is given it: its link, then its content in a code fence. */
function linked(file: string, content: string, language = ""): string {
  return `[${file}](${file}):\n\n\`\`\`${language}\n${content.trim()}\n\`\`\``;
}

/**
 * What the agent is asked: the lint skill's instructions, then the files they link to,
 * the schema and the feature template, since the project linted does not hold the skill's files.
 */
export function lintPrompt(): string {
  return `${instructions(LINT_SKILL)}\n\n${linked("schema.json", LINT_SCHEMA, "json")}\n\n${linked("feature.tpl", LINT_FEATURE_TEMPLATE)}`;
}

/** How many times the lint skill is run before a run that fails fails lint. */
export const LINT_RUNS = 3;

/** The keys the user presses, one at a time. */
export class Keys {
  private readonly chunks: AsyncIterator<Uint8Array>;
  private pressed: number[] = [];

  constructor(input: AsyncIterable<Uint8Array>) {
    this.chunks = input[Symbol.asyncIterator]();
  }

  /** The next key pressed, or nothing when the input has ended. */
  async next(): Promise<string | undefined> {
    while (this.pressed.length === 0) {
      const { done, value } = await this.chunks.next();
      if (done) {
        return undefined;
      }
      this.pressed = [...value];
    }
    return String.fromCharCode(this.pressed.shift() as number);
  }

  /** Stops reading, so that the input does not keep gg from ending. */
  async close(): Promise<void> {
    await this.chunks.return?.();
  }
}

/** Waits for the user to press y or n. Other keys are ignored; end of input means no. */
export async function confirm(keys: Keys): Promise<boolean> {
  for (;;) {
    const key = (await keys.next())?.toLowerCase();
    if (key === "y" || key === "n" || key === undefined) {
      return key === "y";
    }
  }
}

/** The answer to a fix: accepted and applied, rejected, or accepted but it does not apply. */
type Answer = "changed" | "rejected" | "failed";

/**
 * Shows the fixes one at a time, asking the user to accept (y) or reject (n) each. The
 * offending line is read from the fix's file under `root`, and accepted fixes are applied
 * to it, without the agent. Returns the answer to each fix.
 */
export async function review(fixes: lint.Fix[], root: string, keys: Keys, out: Write, err: Write): Promise<Answer[]> {
  const answers: Answer[] = [];
  for (const fix of fixes) {
    const content = lint.isSafe(fix) ? lock.read(join(root, fix.file)) : undefined;
    const offending = content === undefined ? undefined : lint.offending(fix, content);
    out(`\n${lint.show(fix, offending)}\n${lint.PROMPT}`);
    if (!(await confirm(keys))) {
      answers.push("rejected");
      continue;
    }
    const fixed = content === undefined ? undefined : lint.apply(fix, content);
    let applied = false;
    if (fixed !== undefined) {
      try {
        writeFileSync(join(root, fix.file), fixed);
        applied = true;
      } catch {
        // A file that cannot be written is a fix that does not apply.
      }
    }
    if (!applied) {
      err(`gg: fix does not apply to ${fix.file} ${fix.number}\n`);
    }
    answers.push(applied ? "changed" : "failed");
  }
  return answers;
}

/**
 * Updates the lockfile under `root` after lint, as `gg state add` and `gg state rm` do:
 * an item whose fix was accepted is added as it is now, so that it is unchanged next to
 * the lockfile, and an item whose fix was rejected, or which the fix deleted, is removed
 * when the lockfile holds it. Every item of `drift`, the items that had drifted when lint
 * ran, that no fix was suggested for passed lint and is added as well. Returns false when
 * the lockfile could not be updated.
 */
export function updateLock(fixes: lint.Fix[], answers: Answer[], drift: lock.Item[], root: string, err: Write): boolean {
  const changes: (string | undefined)[] = [];
  fixes.forEach((fix, n) => {
    const answer = answers[n];
    if (answer === "failed") {
      return;
    }
    const is = (item: lock.Item, number: string | undefined) => item.file === fix.file && item.number === number;
    // The item as the accepted fix left it: under the number of the line replacing it.
    const number = answer === "changed" ? lint.numberOf(fix.suggested) : undefined;
    const added = lock.snapshot(root).some((item) => is(item, number)) ? number : undefined;
    const held = lock.entries(root).some((item) => is(item, fix.number));
    if (held && added !== fix.number) {
      changes.push(lock.rm(root, fix.file, fix.number));
    }
    if (added !== undefined) {
      changes.push(lock.add(root, fix.file, added));
    }
  });
  const suggested = (item: lock.Item) => fixes.some((fix) => fix.file === item.file && fix.number === item.number);
  for (const item of drift.filter((item) => !suggested(item))) {
    changes.push(lock.add(root, item.file, item.number));
  }
  const failures = changes.filter((change) => change !== undefined);
  failures.forEach((why) => err(`gg: ${why}\n`));
  return failures.length === 0;
}

/** How `gg lint` was called, and what it is configured with. */
export interface Options {
  /** Suggests fixes, for the user to accept or reject. */
  fix: boolean;
  /** Logs all output: what the agent says, does and thinks, as it happens. */
  verbose: boolean;
  /** The model the agent thinks with. */
  model: string | undefined;
  /** The directory holding the agent's settings, models and credentials. */
  agentDir: string | undefined;
}

/**
 * Runs the lint skill with `agent` in `root`, non-interactively, and returns its output,
 * or why it failed. A run that fails is run again, up to `LINT_RUNS` runs. Nothing is
 * shown unless `verbose`: then what the agent says goes to `out`, and what it does to `err`.
 */
export async function runSkill(agent: Agent, root: string, options: Options, out: Write, err: Write): Promise<{ failure?: string; output: string }> {
  const log = new Log(options.verbose, err);
  const task = {
    cwd: root,
    prompt: lintPrompt(),
    model: options.model,
    agentDir: options.agentDir,
    protects: LINT_PROTECTS,
    check: lintRejects,
  };
  const watcher = {
    thinking: () => log.activity("thinking"),
    tool: (name: string, input: unknown) => log.tool(name, input),
    says: (text: string) => {
      log.end();
      if (options.verbose) {
        out(`${text.trim()}\n`);
      }
    },
  };
  let done = { failure: "lint was not run" as string | undefined, output: "" };
  for (let run = 0; run < LINT_RUNS && done.failure !== undefined; run++) {
    done = await agent(task, watcher);
    log.end();
  }
  return done;
}

/**
 * Runs the lint skill with `agent` and reads the fixes in its json output. With `fix`, the
 * user accepts or rejects each fix, and the accepted ones are applied. Without it, the
 * items lint flags are only listed, and lint fails when there are any. Either way the
 * lockfile is updated: for the fixes, and with every drifted item that no fix was
 * suggested for. Finally shows a summary: how many fixes changed the specs, how many were
 * rejected and how many items had passed before, which lint ignored. Returns the exit code.
 */
export async function lintSpecs(agent: Agent, root: string, options: Options, keys: Keys, out: Write, err: Write): Promise<number> {
  const [ignored, drift] = [lock.locked(root), lock.drift(root)];
  const { failure, output } = await runSkill(agent, root, options, out, err);
  if (failure !== undefined) {
    err(`gg: failed to lint: ${failure}\n`);
    return EXIT_FAILURE;
  }
  let fixes: lint.Fix[];
  try {
    fixes = lint.parse(output);
  } catch (thrown) {
    err(`gg: invalid lint output: ${lock.reason(thrown)}\n`);
    return EXIT_FAILURE;
  }
  if (!options.fix) {
    return report(fixes, drift, ignored, root, out, err);
  }
  out(`\n${fixes.length === 0 ? lint.PASS : lint.INTRO}`);
  const answers = await review(fixes, root, keys, out, err);
  const count = (answer: Answer) => answers.filter((given) => given === answer).length;
  const locked = updateLock(fixes, answers, drift, root, err);
  out(`\n${lint.summary(count("changed"), count("rejected"), ignored)}`);
  return count("failed") === 0 && locked ? EXIT_OK : EXIT_FAILURE;
}

/**
 * Lists the items lint flags, without the fixes suggested for them, and updates the
 * lockfile as if each fix was rejected. Fails when lint flags an item.
 */
function report(fixes: lint.Fix[], drift: lock.Item[], ignored: number, root: string, out: Write, err: Write): number {
  out(`\n${fixes.length === 0 ? lint.PASS : lint.FOUND}`);
  for (const fix of fixes) {
    const content = lint.isSafe(fix) ? lock.read(join(root, fix.file)) : undefined;
    out(`\n${lint.flagged(fix, content === undefined ? undefined : lint.offending(fix, content))}`);
  }
  const locked = updateLock(fixes, fixes.map((): Answer => "rejected"), drift, root, err);
  out(`\n${lint.summary(0, 0, ignored)}`);
  if (fixes.length > 0) {
    err(`gg: ${fixes.length} specs fail lint: run \`gg lint --fix\` to fix them\n`);
  }
  return fixes.length === 0 && locked ? EXIT_OK : EXIT_FAILURE;
}
