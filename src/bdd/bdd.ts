// The bdds of a project: which spec each covers, linked back to it by naming convention,
// and generating, with the bdd skill, a bdd for each spec that no bdd covers, and the
// scenarios of the drifted items of the specs a bdd covers.

import { existsSync } from "node:fs";
import { join } from "node:path";

import bddSkill from "./skill/SKILL.md" with { type: "text" };
import { type Agent, instructions } from "../agent/agent";
import { Log, type Write } from "../agent/log";
import { BDD_PROTECTS } from "../hook/hook";
import { read, specs } from "../state/lock";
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

/** A drifted item of a spec, as plan found it: added or modified. */
export interface Drifted {
  file: string;
  path?: string;
  number: string;
  state: "added" | "modified";
}

/**
 * The tag of the scenarios of an item: the spec's path under `specs/`, without `.md`, joined
 * with `-`, then the item's number, e.g. `@state-ls-ls-1.2`.
 */
export function tagOf(file: string, number: string): string {
  return `@${file.replace(/^specs\//, "").replace(/\.md$/, "").split("/").join("-")}-${number}`;
}

/** Whether the bdd of the spec of an item, in the project directory `root`, has a scenario tagged with the item. */
function tagged(root: string, file: string, number: string): boolean {
  const tag = tagOf(file, number).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|\\s)${tag}(?=\\s|$)`).test(read(join(root, featureOf(file))) ?? "");
}

/**
 * The items of `drifted` whose scenarios the bdd of their spec, which exists, needs brought
 * in step with them: each modified item, and each added item no scenario is tagged with yet.
 * Once each, by its tag. spec: cli-plan-plan-1.22
 */
export function stale(root: string, drifted: Drifted[]): Drifted[] {
  const seen = new Set<string>();
  return drifted.filter((item) => {
    const tag = tagOf(item.file, item.number);
    if (seen.has(tag) || !existsSync(join(root, featureOf(item.file)))) {
      return false;
    }
    seen.add(tag);
    return item.state === "modified" || !tagged(root, item.file, item.number);
  });
}

/**
 * What the agent is asked: the bdd skill's instructions, then each spec to cover with the
 * bdd to write for it, and each drifted item whose scenarios to update, in the bdd of its spec.
 */
export function bddPrompt(files: string[], updates: Drifted[] = []): string {
  const sections = [instructions(BDD_SKILL)];
  if (files.length > 0) {
    sections.push(`## Specs to cover\n\n${files.map((file) => `- ${file} -> ${featureOf(file)}`).join("\n")}`);
  }
  if (updates.length > 0) {
    const listed = updates.map((item) => `- ${item.file} ${item.number} (${item.state}) -> ${featureOf(item.file)} ${tagOf(item.file, item.number)}`);
    sections.push(`## Scenarios to update\n\n${listed.join("\n")}`);
  }
  return sections.join("\n\n");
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
 * spec that no bdd covers, and, in the bdds that exist, updates the scenarios of the
 * modified items of `drifted` and adds scenarios for its added items. Nothing is shown
 * unless `verbose`: then what the agent says goes to `out`, and what it does to `err`.
 * Returns why it failed, if it did: also when a spec is left that no bdd covers.
 * spec: cli-plan-plan-1.13, cli-plan-plan-1.22
 */
export async function generateBdds(agent: Agent, root: string, options: Options, out: Write, err: Write, drifted: Drifted[] = []): Promise<string | undefined> {
  const missing = uncovered(root);
  const updates = stale(root, drifted);
  if (missing.length === 0 && updates.length === 0) {
    return undefined;
  }
  const log = new Log(options.verbose, err);
  const task = { cwd: root, prompt: bddPrompt(missing, updates), model: options.model, thinking: options.thinking, agentDir: options.agentDir, protects: BDD_PROTECTS };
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
