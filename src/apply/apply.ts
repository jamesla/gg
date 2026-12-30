// `gg apply`: plans and then generates. When specs have drifted from the lockfile, as
// `gg state ls` lists them, runs `gg plan --fix` first, then runs the generate skill.

import type { Agent } from "../agent/agent";
import type { Write } from "../agent/log";
import { EXIT_FAILURE, EXIT_OK } from "../cli/exit";
import { changedSpecs, generate } from "../generate/generate";
import { type Keys, planned } from "../plan/plan";
import type { Notify } from "../herdr/herdr";
import * as lock from "../state/lock";
import { drift } from "../state/lock";
import { dangling, describe, leftover } from "../refs/refs";
import type { Thinking } from "../config/config";

/** How `gg apply` was called, and what it is configured with. */
export interface Options {
  /** Generates even if plan changes are outstanding. */
  force: boolean;
  /** Logs all output: also what the agent does and thinks, as it happens. */
  verbose: boolean;
  /** The model the agent thinks with. */
  model: string | undefined;
  /** How hard the agent thinks. */
  thinking?: Thinking;
  /** The directory holding the agent's settings, models and credentials. */
  agentDir: string | undefined;
  /** How often, in seconds, the agent is asked for a progress overview as it generates. Without it, every 5 minutes. */
  progressSeconds?: number;
  /** Runs every test, not only those of the changed specs. */
  fullRegressionSuite?: boolean;
  /** Tells herdr what gg is doing: plan tells it gg needs input while it asks to accept a fix. */
  notify?: Notify;
}

/**
 * Runs `gg plan --fix` in the project directory `root` when specs are added or modified,
 * then the generate skill, which runs only the tests of the specs with planned or removed
 * items, unless `fullRegressionSuite`, when it runs every test, and removes the code of the
 * removed items. Plan runs with the user accepting or rejecting each fix with `keys`. When
 * plan fails, it stops without generating, unless `force`: when plan ran to its end but left
 * specs drifted, such as those whose fix was rejected, it says it refuses to generate. Once
 * generating succeeds, `finish` checks the references of src and records what was applied.
 * Returns the exit code: that of plan when it fails and apply stops, otherwise that of
 * generating, which fails when the generate skill ends without its summary line. While plan
 * waits for the user to accept or reject a fix, it tells herdr, `notify`, gg needs input.
 * spec: herdr-integration-herdr-integration-1.6, cli-apply-apply-1.1, cli-apply-apply-1.2, cli-apply-apply-1.8, cli-apply-apply-1.11, cli-apply-apply-1.12, cli-apply-apply-3.1.1, cli-apply-apply-3.3.1
 */
export async function apply(agent: Agent, root: string, options: Options, keys: Keys, out: Write, err: Write): Promise<number> {
  const { force, verbose, model, thinking, agentDir, progressSeconds, notify } = options;
  if (drift(root).length > 0) {
    const plan = await planned(agent, root, { fix: true, verbose, model, thinking, agentDir, notify }, keys, out, err);
    if (plan.code !== EXIT_OK && !force) {
      const left = drift(root).length;
      if (plan.completed && left > 0) {
        err(`gg: refusing to generate: ${left} added or modified specs have not passed plan (see \`gg state ls\`). Run \`gg plan --fix\` first.\n`);
      }
      return plan.code;
    }
  }
  const [toApply, toRemove] = [lock.planned(root), lock.removed(root)];
  const scope = { full: options.fullRegressionSuite ?? false, changed: changedSpecs([...toApply, ...toRemove]), removed: toRemove };
  const code = await generate(agent, root, { force, verbose, model, thinking, agentDir, progressSeconds, scope, needsSummary: true }, out, err);
  return code === EXIT_OK ? finish(root, toApply, toRemove, err) : code;
}

/**
 * Once generating succeeded: fails when src references an item that is neither in the specs
 * nor removed in the lockfile, or still references a removed item. Otherwise removes each
 * removed item from the lockfile, as `gg state rm` does, and marks each planned item, of
 * `toApply`, applied, as `gg state add --applied` does. On failure the items are left planned.
 * spec: cli-apply-apply-1.14, cli-apply-apply-1.15, cli-apply-apply-1.16
 */
export function finish(root: string, toApply: lock.Item[], toRemove: lock.Item[], err: Write): number {
  const current = lock.snapshot(root);
  const strays = dangling(root, current, toRemove);
  if (strays.length > 0) {
    err(`gg: src references spec items that are neither in the specs nor removed: ${describe(strays)}\n`);
    return EXIT_FAILURE;
  }
  const left = leftover(root, current, toRemove);
  if (left.length > 0) {
    err(`gg: src still references removed spec items: ${describe(left)}\n`);
    return EXIT_FAILURE;
  }
  const failures = [
    ...toRemove.map((item) => lock.rm(root, item.file, item.number, item.path)),
    ...toApply.map((item) => lock.add(root, item.file, item.number, item.path, true)),
  ].filter((failure) => failure !== undefined);
  failures.forEach((why) => err(`gg: ${why}\n`));
  return failures.length === 0 ? EXIT_OK : EXIT_FAILURE;
}
