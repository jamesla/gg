// The bdds of a project: which spec each covers, linked back to it by naming convention,
// and generating, with the bdd skill, a bdd for each spec that no bdd covers.

import { existsSync } from "node:fs";
import { join } from "node:path";

import bddSkill from "./skill/SKILL.md" with { type: "text" };
import { type Agent, instructions } from "../agent/agent";
import { Log, type Write } from "../agent/log";
import { BDD_PROTECTS } from "../hook/hook";
import { specs } from "../state/lock";
import type { Thinking } from "../config/config";

/** The bdd skill of this project, as gg was built: what `gg plan` generates bdds with. */
export const BDD_SKILL: string = bddSkill;

/** The directory of the project the bdds are in. */
export const FEATURES = "tests/bdd/features";

/**
 * The bdd that covers a spec file, by naming convention: the spec's path under `specs/`,
 * as a feature under `tests/bdd/features/`, e.g. `specs/state/ls/ls.md` is covered by
 * `tests/bdd/features/state/ls/ls.feature`.
 */
export function featureOf(specFile: string): string {
  return `${FEATURES}/${specFile.replace(/^specs\//, "").replace(/\.md$/, "")}.feature`;
}

/** The spec files of the project directory `root` that no bdd covers. */
export function uncovered(root: string): string[] {
  return specs(root).filter((file) => !existsSync(join(root, featureOf(file))));
}

/** What the agent is asked: the bdd skill's instructions, then each spec to cover with the bdd to write for it. */
export function bddPrompt(files: string[]): string {
  const listed = files.map((file) => `- ${file} -> ${featureOf(file)}`).join("\n");
  return `${instructions(BDD_SKILL)}\n\n## Specs to cover\n\n${listed}`;
}

/** What generating the bdds is configured with. */
export interface Options {
  /** Logs all output: what the agent says, does and thinks, as it happens. */
  verbose: boolean;
  /** The model the agent thinks with. */
  model: string | undefined;
  /** How hard the agent thinks. */
  thinking?: Thinking;
  /** The directory holding the agent's settings, models and credentials. */
  agentDir: string | undefined;
}

/**
 * Generates a bdd from the specs, with the bdd skill run by `agent` in `root`, for each
 * spec that no bdd covers. Nothing is shown unless `verbose`: then what the agent says goes
 * to `out`, and what it does to `err`. Returns why it failed, if it did: also when a spec
 * is left that no bdd covers.
 */
export async function generateBdds(agent: Agent, root: string, options: Options, out: Write, err: Write): Promise<string | undefined> {
  const missing = uncovered(root);
  if (missing.length === 0) {
    return undefined;
  }
  const log = new Log(options.verbose, err);
  const task = { cwd: root, prompt: bddPrompt(missing), model: options.model, thinking: options.thinking, agentDir: options.agentDir, protects: BDD_PROTECTS };
  const { failure } = await agent(task, {
    thinking: () => log.activity("thinking"),
    tool: (name, input) => log.tool(name, input),
    says: (text) => {
      log.end();
      if (options.verbose) {
        out(`${text.trim()}\n`);
      }
    },
  });
  log.end();
  if (failure !== undefined) {
    return `failed to generate bdds: ${failure}`;
  }
  const left = uncovered(root);
  return left.length === 0 ? undefined : `no bdd was generated for ${left.join(", ")}`;
}
