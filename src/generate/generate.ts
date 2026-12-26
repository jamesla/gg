// The generate skill, implemented in code: an agent of the pi sdk is given the skill's
// instructions and runs them in the project directory. `gg generate` runs it on its own,
// `gg apply` once it has planned.

import generateSkill from "./skill/SKILL.md" with { type: "text" };
import { type Agent, instructions } from "../agent/agent";
import { Log, type Write } from "../agent/log";
import { EXIT_FAILURE, EXIT_OK } from "../cli/exit";
import { GENERATE_PROTECTS } from "../hook/hook";
import { uncovered } from "../bdd/bdd";
import { drift } from "../state/lock";

/** The generate skill of this project, as gg was built: what `gg generate` runs. */
export const GENERATE_SKILL: string = generateSkill;

/** What a point starts with. */
const POINT = "⏺";
/** What the summary the generate skill ends with starts with. */
const SUMMARY = "Generate: ";

/**
 * One thing the agent said, as gg shows it: each of its lines that is not blank a point,
 * e.g. `⏺ All 42 scenarios pass.`, so that gg outputs only points. A last line that is the
 * summary, e.g. `Generate: success. ...`, is shown apart from the points, after a blank line.
 */
export function point(said: string): string {
  const text = said.trim();
  const last = text.lastIndexOf("\n") + 1;
  const at = text.slice(last).startsWith(SUMMARY) ? last : text.length;
  const [before, summary] = [text.slice(0, at), text.slice(at)];
  const points = before
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((line) => `${POINT} ${line}\n`);
  return points.join("") + (summary === "" ? "" : `\n${summary}\n`);
}

/** How the generate skill is run, and what it is configured with. */
export interface Options {
  /** Generates even if plan changes are outstanding: specs are added or modified since they passed plan. */
  force: boolean;
  /** Logs what the agent does and thinks, as it happens, as well. */
  verbose: boolean;
  /** The model the agent thinks with. */
  model: string | undefined;
  /** The directory holding the agent's settings, models and credentials. */
  agentDir: string | undefined;
}

/**
 * Runs the generate skill with `agent` in the project directory `root`. Refuses to generate
 * any code while a spec is missing a bdd, and, unless `force`, while specs have been added
 * or modified since they passed plan: gg then advises to run plan first. Each thing the
 * agent says is output as a point, and the summary it ends with after them. Returns the
 * exit code.
 */
export async function generate(agent: Agent, root: string, options: Options, out: Write, err: Write): Promise<number> {
  const missing = uncovered(root);
  if (missing.length > 0) {
    err(`gg: refusing to generate: ${missing.length} specs are missing a bdd (${missing.join(", ")}). Run \`gg plan\` first.\n`);
    return EXIT_FAILURE;
  }
  const drifted = options.force ? 0 : drift(root).length;
  if (drifted > 0) {
    err(
      `gg: refusing to generate: ${drifted} added or modified specs have not passed plan (see \`gg state ls\`). Run \`gg plan --fix\` first.\n`,
    );
    return EXIT_FAILURE;
  }
  const log = new Log(options.verbose, err);
  const task = { cwd: root, prompt: instructions(GENERATE_SKILL), model: options.model, agentDir: options.agentDir, protects: GENERATE_PROTECTS };
  const { failure } = await agent(task, {
    thinking: () => log.activity("thinking"),
    tool: (name, input) => log.tool(name, input),
    says: (text) => {
      log.end();
      out(point(text));
    },
  });
  log.end();
  if (failure !== undefined) {
    err(`gg: failed to generate: ${failure}\n`);
    return EXIT_FAILURE;
  }
  return EXIT_OK;
}
