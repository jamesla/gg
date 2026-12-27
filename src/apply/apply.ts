// `gg apply`: plans and then generates. When specs have drifted from the lockfile, as
// `gg state ls` lists them, runs `gg plan --fix` first, then runs the generate skill.

import type { Agent } from "../agent/agent";
import type { Write } from "../agent/log";
import { EXIT_OK } from "../cli/exit";
import { generate } from "../generate/generate";
import { type Keys, planSpecs } from "../plan/plan";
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
}

/**
 * Runs `gg plan --fix` in the project directory `root` when specs are added or modified,
 * the user accepting or rejecting each fix with `keys`, then, once plan has completed
 * without failing, the generate skill. Returns the exit code: that of plan when it fails,
 * otherwise that of generating.
 */
export async function apply(agent: Agent, root: string, options: Options, keys: Keys, out: Write, err: Write): Promise<number> {
  const { force, verbose, model, thinking, agentDir } = options;
  if (drift(root).length > 0) {
    const planned = await planSpecs(agent, root, { fix: true, verbose, model, thinking, agentDir }, keys, out, err);
    if (planned !== EXIT_OK) {
      return planned;
    }
  }
  return generate(agent, root, { force, verbose, model, thinking, agentDir }, out, err);
}
