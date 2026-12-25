// `gg apply`: lints and then generates. Runs `gg lint --fix` and, once it has completed,
// `gg generate`, as each of them runs on its own.

import type { Agent } from "../agent/agent";
import type { Write } from "../agent/log";
import { EXIT_OK } from "../cli/exit";
import { generate } from "../generate/generate";
import { type Keys, lintSpecs } from "../lint/lint";

/** What `gg apply` is configured with. */
export interface Options {
  /** The model the agent thinks with. */
  model: string | undefined;
  /** The directory holding the agent's settings, models and credentials. */
  agentDir: string | undefined;
}

/**
 * Runs `gg lint --fix` in the project directory `root`, the user accepting or rejecting
 * each fix with `keys`, then, once lint has completed without failing, `gg generate`.
 * Returns the exit code: that of lint when it fails, otherwise that of generate.
 */
export async function apply(agent: Agent, root: string, options: Options, keys: Keys, out: Write, err: Write): Promise<number> {
  const { model, agentDir } = options;
  const linted = await lintSpecs(agent, root, { fix: true, verbose: false, model, agentDir }, keys, out, err);
  if (linted !== EXIT_OK) {
    return linted;
  }
  return generate(agent, root, { force: false, verbose: false, model, agentDir }, out, err);
}
