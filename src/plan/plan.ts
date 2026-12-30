// `gg plan`: runs the plan skill with an agent of the pi sdk, lets the user accept or
// reject each fix it suggests, applies the accepted ones, updates the lockfile and
// generates a bdd for each spec that no bdd covers.

import { writeFileSync } from "node:fs";
import { join } from "node:path";

import featureTemplate from "./skill/feature.tpl" with { type: "text" };
import inbuiltSpecs from "./skill/inbuilt.md" with { type: "text" };
import planSchema from "./skill/schema.json" with { type: "text" };
import planSkill from "./skill/SKILL.md" with { type: "text" };
import { type Agent, instructions } from "../agent/agent";
import { type Drifted, generateBdds } from "../bdd/bdd";
import { Log, type Write } from "../agent/log";
import { EXIT_FAILURE, EXIT_OK } from "../cli/exit";
import { PLAN_PROTECTS, planRejects } from "../hook/hook";
import * as lock from "../state/lock";
import * as plan from "./fixes";
import { writePrompts } from "./prompts";
import type { Thinking } from "../config/config";
import type { Notify } from "../herdr/herdr";

/** The plan skill of this project, as gg was built: what `gg plan` runs. */
export const PLAN_SKILL: string = planSkill;
/** The schema of the plan skill's output, which the skill links to. */
// Imported as text, whatever the file holds.
export const PLAN_SCHEMA = planSchema as unknown as string;
/** The feature template the skill checks feature specs against, which the skill links to. */
export const PLAN_FEATURE_TEMPLATE: string = featureTemplate;
/**
 * gg's inbuilt specs, the conventions of the generate skill, which the skill checks the
 * project's specs against for overlaps and contradictions, and links to. spec: cli-plan-plan-1.9.11
 */
export const PLAN_INBUILT_SPECS: string = inbuiltSpecs;

/** A file of the skill as the agent is given it: its link, then its content in a code fence. */
function linked(file: string, content: string, language = ""): string {
  return `[${file}](${file}):\n\n\`\`\`${language}\n${content.trim()}\n\`\`\``;
}

/**
 * What the agent is asked: the plan skill's instructions, then the files they link to,
 * the schema, the feature template and gg's inbuilt specs, since the project planned does
 * not hold the skill's files.
 */
export function planPrompt(): string {
  const files = [linked("schema.json", PLAN_SCHEMA, "json"), linked("feature.tpl", PLAN_FEATURE_TEMPLATE), linked("inbuilt.md", PLAN_INBUILT_SPECS, "markdown")];
  return [instructions(PLAN_SKILL), ...files].join("\n\n");
}

/** How many times the plan skill is run before a run that fails fails plan. */
export const PLAN_RUNS = 3;

/** The variable naming the gg binary the plan skill runs `gg state ls` with: the running gg. */
export const GG_BIN_ENV = "GG_BIN";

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

/** How the user answers a prompt: accept (y), reject (n) or accept all (a), this fix and every one after it. */
export type Choice = "y" | "n" | "a";

/** Waits for the user to press y, n or a. Other keys are ignored; end of input means no. */
export async function confirm(keys: Keys): Promise<Choice> {
  for (;;) {
    const key = (await keys.next())?.toLowerCase();
    if (key === "y" || key === "n" || key === "a" || key === undefined) {
      return key ?? "n";
    }
  }
}

/** Waits for the user's answer, as `confirm` does, telling herdr, `notify`, gg needs input meanwhile. spec: cli-plan-plan-2.14, herdr-integration-herdr-integration-1.6 */
async function answered(keys: Keys, notify: Notify): Promise<Choice> {
  notify("needs input");
  try {
    return await confirm(keys);
  } finally {
    notify("working");
  }
}

/** The answer to a fix: accepted and applied, rejected, or accepted but it does not apply. */
type Answer = "changed" | "rejected" | "failed";

/**
 * Shows the fixes one at a time, asking the user to accept (y) or reject (n) each, or to
 * accept all (a): that fix and every one after it, which are then shown without asking.
 * The offending line is read from the fix's file under `root`, and accepted fixes are
 * applied to it, without the agent. While it waits for an answer, it tells herdr, `notify`,
 * that gg needs input, and that it is working again once answered. Returns the answer to each fix.
 * spec: cli-plan-plan-2.14
 */
export async function review(fixes: plan.Fix[], root: string, keys: Keys, out: Write, err: Write, notify: Notify = () => {}): Promise<Answer[]> {
  const answers: Answer[] = [];
  let all = false;
  for (const fix of fixes) {
    const content = plan.isSafe(fix) ? lock.read(join(root, fix.file)) : undefined;
    const offending = content === undefined ? undefined : plan.offending(fix, content);
    out(all ? `\n${plan.show(fix, offending)}` : `\n${plan.show(fix, offending)}\n${plan.PROMPT}`);
    const choice: Choice = all ? "a" : await answered(keys, notify);
    all = choice === "a";
    if (choice === "n") {
      answers.push("rejected");
      continue;
    }
    const fixed = content === undefined ? undefined : plan.apply(fix, content);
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
 * The fix with the path of its offending item in its file under `root`, when its item is
 * there and the fix identifies it: the fix then applies to that item only.
 */
export function resolve(fix: plan.Fix, root: string): plan.Fix {
  const content = plan.isSafe(fix) ? lock.read(join(root, fix.file)) : undefined;
  const found = content === undefined ? undefined : plan.locate(fix, content);
  return found === undefined ? fix : { ...fix, path: found.path };
}

/**
 * Updates the lockfile under `root` after plan, as `gg state add` and `gg state rm` do,
 * changing only the items the fixes identify, by their path: an item whose replacement was
 * accepted is added as it is now, so that it is planned. An item whose deletion was accepted,
 * or that a replacement under another number took the place of, is left in the lockfile when
 * it holds it, as removed, for `gg apply` to remove its code. An item whose fix was rejected
 * is removed when the lockfile holds it, so that it is left drifted for the user to edit by
 * hand. Every item of `drift`, the items that had drifted when plan ran, that no fix was
 * suggested for passed plan and is added as well, unless an accepted fix changed it: it is
 * planned again. Returns false when the lockfile could not be updated.
 * spec: cli-plan-plan-1.4, cli-plan-plan-1.5, cli-plan-plan-1.7, cli-plan-plan-1.16, cli-plan-plan-1.19, cli-plan-plan-1.20
 */
export function updateLock(fixes: plan.Fix[], answers: Answer[], drift: lock.Item[], root: string, err: Write): boolean {
  const changes: (string | undefined)[] = [];
  fixes.forEach((fix, n) => {
    const answer = answers[n];
    const { file, path } = fix;
    if (answer === "failed" || path === undefined) {
      return;
    }
    const at = (number: string): lock.Item => ({ file, path, number, hash: "" });
    // The item as the accepted fix left it: under the number of the line replacing it.
    const number = answer === "changed" ? plan.numberOf(fix.suggested) : undefined;
    const added = number !== undefined && lock.snapshot(root).some((item) => lock.same(item, at(number))) ? number : undefined;
    const held = lock.entries(root).some((item) => lock.same(item, at(fix.number)));
    const exists = lock.snapshot(root).some((item) => lock.same(item, at(fix.number)));
    if (held && exists && added !== fix.number) {
      changes.push(lock.rm(root, file, fix.number, path));
    }
    if (added !== undefined) {
      changes.push(lock.add(root, file, added, path));
    }
  });
  const suggested = (item: lock.Item) => fixes.some((fix) => fix.file === item.file && fix.number === item.number && (fix.path === undefined || fix.path === item.path));
  const current = lock.snapshot(root);
  const unchanged = (item: lock.Item) => current.some((now) => lock.same(now, item) && now.hash === item.hash);
  for (const item of drift.filter((item) => !suggested(item) && unchanged(item))) {
    changes.push(lock.add(root, item.file, item.number, item.path));
  }
  const failures = changes.filter((change) => change !== undefined);
  failures.forEach((why) => err(`gg: ${why}\n`));
  return failures.length === 0;
}

/** How `gg plan` was called, and what it is configured with. */
export interface Options {
  /** Suggests fixes, for the user to accept or reject. */
  fix: boolean;
  /** Logs all output: what the agent says, does and thinks, as it happens. */
  verbose: boolean;
  /** The model the agent thinks with. */
  model: string | undefined;
  /** How hard the agent thinks. */
  thinking?: Thinking;
  /** The directory holding the agent's settings, models and credentials. */
  agentDir: string | undefined;
  /** Reports to herdr that gg needs input while it waits for an answer to a fix, and that it works again once answered. */
  notify?: Notify;
}

/**
 * Runs the plan skill with `agent` in `root`, non-interactively, and returns its output,
 * the running gg named in `GG_BIN_ENV` for the skill to list the drifted specs with,
 * or why it failed. A run that fails is run again, up to `PLAN_RUNS` runs. Nothing is
 * shown unless `verbose`: then what the agent says goes to `out`, and what it does to `err`.
 */
export async function runSkill(agent: Agent, root: string, options: Options, out: Write, err: Write): Promise<{ failure?: string; output: string }> {
  // The skill lists the drifted specs with the gg that runs it, whatever gg the project builds.
  process.env[GG_BIN_ENV] = process.execPath;
  const log = new Log(options.verbose, err);
  const task = {
    cwd: root,
    prompt: planPrompt(),
    model: options.model,
    thinking: options.thinking,
    agentDir: options.agentDir,
    protects: PLAN_PROTECTS,
    check: planRejects,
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
  let done = { failure: "plan was not run" as string | undefined, output: "" };
  for (let run = 0; run < PLAN_RUNS && done.failure !== undefined; run++) {
    done = await agent(task, watcher);
    log.end();
  }
  return done;
}

/** The key of a spec item, by its file, path and number. */
function key(item: { file: string; path?: string; number: string }): string {
  return `${item.file}:${item.path ?? ""}:${item.number}`;
}

/** What one round of plan came to. */
interface Round {
  /** Why it failed, if it did: then plan ends at once, with nothing more to show. */
  failure?: string;
  /** Whether the specs passed it. */
  passes: boolean;
  changed: number;
  rejected: number;
  /** How many items it flagged without --fix. */
  flagged: number;
}

/**
 * One round of plan over `drift`, the items that have drifted: runs the plan skill and reads
 * the fixes in its json output, leaving out those of `addressed`, the items an earlier round
 * of this plan suggested a fix for already. With `fix`, the user accepts or rejects each fix,
 * and the accepted ones are applied. Without it, the items plan flags are only listed. Either
 * way the lockfile is updated: for the fixes, and with every drifted item that no fix was
 * suggested for. Adds the items of its fixes to `addressed`.
 */
async function round(agent: Agent, root: string, options: Options, drift: lock.Item[], addressed: Set<string>, keys: Keys, out: Write, err: Write): Promise<Round> {
  const { failure, output } = await runSkill(agent, root, options, out, err);
  if (failure !== undefined) {
    return { failure: `failed to plan: ${failure}`, passes: false, changed: 0, rejected: 0, flagged: 0 };
  }
  let fixes: plan.Fix[];
  try {
    fixes = plan
      .parse(output)
      .map((fix) => resolve(fix, root))
      .filter((fix) => !addressed.has(key(fix)));
  } catch (thrown) {
    return { failure: `invalid plan output: ${lock.reason(thrown)}`, passes: false, changed: 0, rejected: 0, flagged: 0 };
  }
  // A fix that does not say which of the items of its number it is for addresses each of them.
  const items = lock.snapshot(root);
  for (const fix of fixes) {
    const of = fix.path === undefined ? items.filter((item) => item.file === fix.file && item.number === fix.number) : [];
    [fix, ...of].forEach((item) => addressed.add(key(item)));
  }
  if (!options.fix) {
    return { passes: report(fixes, drift, root, out, err), changed: 0, rejected: 0, flagged: fixes.length };
  }
  out(`\n${fixes.length === 0 ? plan.PASS : plan.INTRO}`);
  const answers = await review(fixes, root, keys, out, err, options.notify);
  const count = (answer: Answer) => answers.filter((given) => given === answer).length;
  const locked = updateLock(fixes, answers, drift, root, err);
  return { passes: count("failed") === 0 && locked, changed: count("changed"), rejected: count("rejected"), flagged: 0 };
}

/**
 * Plans the specs in `root` in rounds, until `gg state ls` lists no added or modified items
 * but those a fix was suggested for, which the user rejected: a round checks the items that
 * drifted, and the fixes accepted in it may make items drift again, such as one it adds or
 * one whose text runs on into the line a fix deleted, which the next round checks. Plan
 * stops at the first round the specs fail. When the specs pass, a bdd is generated from them
 * for each spec that no bdd covers. Finally shows a summary: how many fixes changed the
 * specs, how many were rejected and how many items had passed before, which plan ignored.
 * With --fix, when items are left drifted, such as those whose fix was rejected, plan fails
 * and names each of them. Returns the exit code: zero only when `gg state ls` lists no
 * added or modified items.
 */
export async function planSpecs(agent: Agent, root: string, options: Options, keys: Keys, out: Write, err: Write): Promise<number> {
  const done = await planned(agent, root, options, keys, out, err);
  if (done.completed) {
    out(stateListing(root));
  }
  return done.code;
}

/** The command plan ends its output with the output of, after its summary. */
export const STATE_LS = "$ gg state ls";

/** The end of plan's output: the output of `gg state ls` in `root`, after the command, a blank line apart. spec: cli-plan-plan-1.21 */
export function stateListing(root: string): string {
  return `\n${STATE_LS}\n${lock.ls(root, false)}`;
}

/** How plan ended: its exit code, and whether it ran to its summary rather than stopping at a failure. */
export interface Planned {
  code: number;
  completed: boolean;
}

/** Plans the specs in `root` as `planSpecs` does, saying how plan ended. */
export async function planned(agent: Agent, root: string, options: Options, keys: Keys, out: Write, err: Write): Promise<Planned> {
  const ignored = lock.locked(root);
  const addressed = new Set<string>();
  let [changed, rejected, flagged] = [0, 0, 0];
  let passes = true;
  const seen = new Map<string, Drifted>();
  for (let drift = lock.drift(root), first = true; passes && (first || drift.length > 0); first = false) {
    for (const item of drifted(root)) {
      seen.set(key(item), seen.get(key(item)) ?? item);
    }
    const done = await round(agent, root, options, drift, addressed, keys, out, err);
    if (done.failure !== undefined) {
      err(`gg: ${done.failure}\n`);
      return { code: EXIT_FAILURE, completed: false };
    }
    [changed, rejected, flagged, passes] = [changed + done.changed, rejected + done.rejected, flagged + done.flagged, done.passes];
    drift = lock.drift(root).filter((item) => !addressed.has(key(item)));
  }
  const bdds = passes ? await generateBdds(agent, root, options, out, err, passedPlan(root, [...seen.values()])) : undefined;
  // Each eval item gets a prompt in the evals data, when it has none. spec: cli-plan-plan-1.24
  writePrompts(root);
  out(`\n${plan.summary(changed, rejected, ignored)}`);
  const left = lock.drift(root);
  if (options.fix && left.length > 0) {
    out(`\n${plan.failed(left)}`);
  }
  if (flagged > 0) {
    err(`gg: ${flagged} specs fail plan: run \`gg plan --fix\` to fix them\n`);
  }
  if (bdds !== undefined) {
    err(`gg: ${bdds}\n`);
    return { code: EXIT_FAILURE, completed: true };
  }
  return { code: passes && left.length === 0 ? EXIT_OK : EXIT_FAILURE, completed: true };
}

/** The items of the specs in `root` that have drifted from the lockfile, with how: added or modified. */
function drifted(root: string): Drifted[] {
  return lock.states(root).flatMap(({ item, state }) => (state === "added" || state === "modified" ? [{ file: item.file, path: item.path, number: item.number, state }] : []));
}

/**
 * The items of `drifted` that passed this plan: planned now. Their bdd scenarios are brought
 * in step with them, not those of an item rejected, still drifted, or deleted. spec: cli-plan-plan-1.22
 */
function passedPlan(root: string, drifted: Drifted[]): Drifted[] {
  const planned = new Set(lock.planned(root).map(key));
  return drifted.filter((item) => planned.has(key(item)));
}

/**
 * Lists the items plan flags, without the fixes suggested for them, and updates the
 * lockfile as if each fix was rejected. Returns whether the specs pass: plan flags no item.
 */
function report(fixes: plan.Fix[], drift: lock.Item[], root: string, out: Write, err: Write): boolean {
  out(`\n${fixes.length === 0 ? plan.PASS : plan.FOUND}`);
  for (const fix of fixes) {
    const content = plan.isSafe(fix) ? lock.read(join(root, fix.file)) : undefined;
    out(`\n${plan.flagged(fix, content === undefined ? undefined : plan.offending(fix, content))}`);
  }
  const locked = updateLock(fixes, fixes.map((): Answer => "rejected"), drift, root, err);
  return fixes.length === 0 && locked;
}
