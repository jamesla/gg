// `gg apply`: plans and then generates. When specs have drifted from the lockfile, as
// `gg state ls` lists them, runs `gg plan --fix` first, then runs the generate skill.

import type { Agent } from "../agent/agent";
import type { Write } from "../agent/log";
import { EXIT_OK } from "../cli/exit";
import { changedSpecs, generate } from "../generate/generate";
import { type Keys, planned } from "../plan/plan";
import { drift } from "../state/lock";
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
}

/**
 * Runs `gg plan --fix` in the project directory `root` when specs are added or modified,
 * then the generate skill, which runs only the tests of the specs that were added or
 * modified, unless `fullRegressionSuite`, when it runs every test. Plan runs with
 * the user accepting or rejecting each fix with `keys`, then the generate skill. When plan
 * fails, it stops without generating, unless `force`: when plan ran to its end but left
 * specs drifted, such as those whose fix was rejected, it says it refuses to generate.
 * Returns the exit code: that of plan when it fails and apply stops, otherwise that of
 * generating, which fails when the generate skill ends without its summary line.
 */
export async function apply(agent: Agent, root: string, options: Options, keys: Keys, out: Write, err: Write): Promise<number> {
  const { force, verbose, model, thinking, agentDir, progressSeconds } = options;
  const drifted = drift(root);
  const scope = { full: options.fullRegressionSuite ?? false, changed: changedSpecs(drifted) };
  if (drifted.length > 0) {
    const plan = await planned(agent, root, { fix: true, verbose, model, thinking, agentDir }, keys, out, err);
    if (plan.code !== EXIT_OK && !force) {
      const left = drift(root).length;
      if (plan.completed && left > 0) {
        err(`gg: refusing to generate: ${left} added or modified specs have not passed plan (see \`gg state ls\`). Run \`gg plan --fix\` first.\n`);
      }
      return plan.code;
    }
  }
  return generate(agent, root, { force, verbose, model, thinking, agentDir, progressSeconds, scope, needsSummary: true }, out, err);
}
