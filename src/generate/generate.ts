// The generate skill, implemented in code: an agent of the pi sdk is given the skill's
// instructions and runs them in the project directory. `gg generate` runs it on its own,
// `gg apply` once it has planned.

import generateSkill from "./skill/SKILL.md" with { type: "text" };
import { type Agent, instructions } from "../agent/agent";
import { Log, type Write } from "../agent/log";
import { EXIT_FAILURE, EXIT_OK } from "../cli/exit";
import { GENERATE_PROTECTS } from "../hook/hook";
import { uncovered } from "../bdd/bdd";
import { drift, planned, removed } from "../state/lock";
import { idOf } from "../refs/refs";
import type { Thinking } from "../config/config";

/** The generate skill of this project, as gg was built: what `gg generate` runs. */
export const GENERATE_SKILL: string = generateSkill;

/** What a point starts with. */
const POINT = "⏺";
/** What the summary the generate skill ends with starts with. */
const SUMMARY = "Generate: ";
/** What the summary starts with when generating failed. */
const FAILURE = `${SUMMARY}failure`;
/** What the heading of a block starts with: a blocker, e.g. `# conflict`, the agent reports on failure. */
const HEADING = "# ";
/** How far a block is indented. */
const INDENT = "  ";
/** A line of a block naming a spec item: its location, its number, then its text. */
const ITEM = /^(\S+:\d+)\s+(\d+(?:\.\d+)*)\s+(\S.*)$/;
/** The space after the widest location of the items of the blocks, and after the widest number. */
const [LOCATION_GAP, NUMBER_GAP] = [4, 2];
/** What a progress overview the agent gives starts with. */
const OVERVIEW = ">>";
/** The rule above and below the heading of a progress overview. */
const RULE = "=".repeat(30);

/** How often the agent is asked for a progress overview by default, in seconds: every 5 minutes. */
export const PROGRESS_SECONDS = 300;

/** What the agent is asked each time a progress overview is due. */
export const PROGRESS_ASK =
  "Time for a progress overview: say it now as one line starting with `>> `, e.g. `>> making good progress, code is built 5/185 evals are passing, eta around 17 minutes.`, then carry on generating where you left off.";

/** What the agent is told when it stops after a progress overview, before its summary. */
export const CARRY_ON = "Carry on generating where you left off, and end with the summary line.";

/** Why the agent's final message is not one it may end with: a progress overview is not. */
export function endsGenerating(output: string): string | undefined {
  const last = output.trim().split("\n").pop() ?? "";
  return last.trim().startsWith(OVERVIEW) ? CARRY_ON : undefined;
}

/** A progress overview, e.g. `>> making good progress`, as gg shows it: under a heading. */
export function showOverview(line: string): string {
  return `${RULE}\nprogress update\n${RULE}\n${line}\n`;
}

/** A thing the agent said, split up as gg shows it. */
export interface Said {
  /** Its lines that are points, e.g. `All 42 scenarios pass.`. */
  points: string[];
  /** Its blocks, each the lines of one blocker, its heading first, e.g. `# conflict`. */
  blocks: string[][];
  /** The summary it ends with, e.g. `Generate: success. ...`, if it does. */
  summary: string | undefined;
}

/**
 * Splits one thing the agent said: each line that is not blank is a point, until a line
 * that is a heading, e.g. `# conflict`, which starts a block of the lines after it, up to
 * the next heading. A last line that is the summary, e.g. `Generate: success. ...`, is kept
 * apart from them.
 */
export function split(said: string): Said {
  const lines = said
    .trim()
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const summary = lines[lines.length - 1]?.startsWith(SUMMARY) ? lines.pop() : undefined;
  const found: Said = { points: [], blocks: [], summary };
  for (const line of lines) {
    if (line.startsWith(HEADING)) {
      found.blocks.push([line]);
    } else if (found.blocks.length > 0) {
      found.blocks[found.blocks.length - 1]?.push(line);
    } else {
      found.points.push(line);
    }
  }
  return found;
}

/**
 * The blocks, as gg shows them: each after an empty line, indented, with the locations and
 * numbers of the spec items in all of them in columns as wide as the widest of each.
 */
export function showBlocks(blocks: string[][]): string {
  const items = blocks.flat().flatMap((line) => {
    const item = ITEM.exec(line);
    return item ? [item] : [];
  });
  const width = (at: number) => Math.max(0, ...items.map((item) => (item[at] ?? "").length));
  const [location, number] = [width(1) + LOCATION_GAP, width(2) + NUMBER_GAP];
  const shown = (line: string) => {
    const item = ITEM.exec(line);
    return item ? `${(item[1] ?? "").padEnd(location)}${(item[2] ?? "").padEnd(number)}${item[3]}` : line;
  };
  return blocks.map((block) => `\n${block.map((line) => `${INDENT}${shown(line)}\n`).join("")}`).join("");
}

/**
 * What gg shows of what the agent says as it generates: each point as it is said, e.g.
 * `⏺ All 42 scenarios pass.`, each progress overview, e.g. `>> making good progress`, under
 * a heading and between empty lines, and, once the agent ends with its summary or stops,
 * the blocks it reported, then the summary, after an empty line.
 */
export class Report {
  private readonly blocks: string[][] = [];
  /** True once the agent has said its summary is a failure. */
  failed = false;
  /** True once the agent has said its summary. */
  summarised = false;
  /** True once anything is shown. */
  private shown = false;
  /** True when a progress overview was shown last: the next point comes after an empty line. */
  private gap = false;

  constructor(private readonly out: Write) {}

  private write(text: string): void {
    if (text !== "") {
      this.out(text);
      this.shown = true;
    }
  }

  /** Shows one thing the agent said. */
  says(text: string): void {
    const { points, blocks, summary } = split(text);
    for (const line of points) {
      const overview = line.startsWith(OVERVIEW);
      this.write(overview ? `${this.shown ? "\n" : ""}${showOverview(line)}` : `${this.gap ? "\n" : ""}${POINT} ${line}\n`);
      this.gap = overview;
    }
    this.blocks.push(...blocks);
    if (summary !== undefined) {
      this.end();
      this.summarised = true;
      this.failed = summary.startsWith(FAILURE);
      this.write(`\n${summary}\n`);
      this.gap = false;
    }
  }

  /** Shows the blocks reported and not yet shown, each after an empty line. */
  end(): void {
    const blocks = showBlocks(this.blocks.splice(0));
    this.write(blocks);
    this.gap &&= blocks === "";
  }
}

/** Which tests the generate skill runs: the full regression suite, or only those of the changed specs. */
export interface Scope {
  /** Runs every test, of every spec. */
  full: boolean;
  /** The spec files that changed: those with planned or removed items. */
  changed: string[];
  /** The removed items, whose code the generate skill removes. */
  removed?: { file: string; number: string }[];
}

/** The heading of the part of the prompt that says which tests the generate skill runs. */
export const TESTS_TO_RUN = "## Tests to run";

/** The heading of the part of the prompt that lists the removed items whose code the generate skill removes. */
export const ITEMS_TO_REMOVE = "## Items to remove";

/**
 * What the generate skill is told about the removed items: for each, by its id, to remove
 * the src, unit tests and bdd scenarios that reference only it, and its reference from those
 * that reference other items too. Nothing when no item was removed.
 * spec: cli-apply-apply-1.15
 */
export function itemsToRemove(removed: { file: string; number: string }[]): string {
  if (removed.length === 0) {
    return "";
  }
  const listed = removed.map((item) => `- ${idOf(item)} (${item.file} ${item.number})`).join("\n");
  return `\n\n${ITEMS_TO_REMOVE}\n\nThese items were removed from the specs. Remove the src, unit tests and bdd scenarios that reference only them, and remove their references from the code that also implements other items, so that no file references them:\n\n${listed}`;
}

/** The spec files of the items, each once, in order. spec: cli-apply-apply-1.11 */
export function changedSpecs(items: { file: string }[]): string[] {
  return [...new Set(items.map((item) => item.file))].sort();
}

/**
 * What the generate skill is told about which tests to run: every test with the full
 * regression suite, otherwise only the tests of the changed specs, which gg lists, or, when
 * no spec drifted from the lockfile, those git shows changed since the last commit.
 */
export function testsToRun(scope: Scope): string {
  if (scope.full) {
    return `${TESTS_TO_RUN}\n\nThe full regression suite: run every test of every spec, the evals, bdds and unit tests.`;
  }
  const only = "Only the tests of the changed specs, not the full regression suite: their evals, their bdds and the unit tests of the src that implements them.";
  if (scope.changed.length === 0) {
    return `${TESTS_TO_RUN}\n\n${only} No spec has planned or removed items, so the changed specs are those git shows changed since the last commit; when it shows none, run the full regression suite.`;
  }
  return `${TESTS_TO_RUN}\n\n${only} The changed specs:\n\n${scope.changed.map((file) => `- ${file}`).join("\n")}`;
}

/** How the generate skill is run, and what it is configured with. */
export interface Options {
  /** Generates even if plan changes are outstanding: specs are added or modified since they passed plan. */
  force: boolean;
  /** Logs what the agent does and thinks, as it happens, as well. */
  verbose: boolean;
  /** The model the agent thinks with. */
  model: string | undefined;
  /** How hard the agent thinks. */
  thinking?: Thinking;
  /** The directory holding the agent's settings, models and credentials. */
  agentDir: string | undefined;
  /** How often, in seconds, the agent is asked for a progress overview. Without it, every 5 minutes. */
  progressSeconds?: number;
  /** Which tests the agent runs. Without it, only those of the specs that drifted from the lockfile. */
  scope?: Scope;
  /** Fails when the agent ends without its summary line, as `gg apply` does. */
  needsSummary?: boolean;
}

/** Why generating failed when the agent ended without its summary line. */
export const NO_SUMMARY = "the generate skill ended without its summary line";

/**
 * Runs the generate skill with `agent` in the project directory `root`. Refuses to generate
 * any code while a spec is missing a bdd, and, unless `force`, while specs have been added
 * or modified since they passed plan: gg then advises to run plan first. What the agent
 * says is output as points, then the blockers it reported on failure, then its summary.
 * Returns the exit code: a failure when the agent fails or its summary says it failed.
 */
export async function generate(agent: Agent, root: string, options: Options, out: Write, err: Write): Promise<number> {
  const missing = uncovered(root);
  if (missing.length > 0) {
    err(`gg: refusing to generate: ${missing.length} specs are missing a bdd (${missing.join(", ")}). Run \`gg plan\` first.\n`);
    return EXIT_FAILURE;
  }
  const items = drift(root);
  const drifted = options.force ? 0 : items.length;
  if (drifted > 0) {
    err(
      `gg: refusing to generate: ${drifted} added or modified specs have not passed plan (see \`gg state ls\`). Run \`gg plan --fix\` first.\n`,
    );
    return EXIT_FAILURE;
  }
  const scope = options.scope ?? { full: false, changed: changedSpecs([...planned(root), ...removed(root)]), removed: removed(root) };
  const log = new Log(options.verbose, err);
  const report = new Report((text) => text !== "" && out(text));
  const progress = { every: (options.progressSeconds ?? PROGRESS_SECONDS) * 1000, ask: PROGRESS_ASK };
  const task = {
    cwd: root,
    prompt: `${instructions(GENERATE_SKILL)}\n\n${testsToRun(scope)}${itemsToRemove(scope.removed ?? [])}`,
    model: options.model,
    thinking: options.thinking,
    agentDir: options.agentDir,
    protects: GENERATE_PROTECTS,
    reverts: GENERATE_PROTECTS,
    check: endsGenerating,
    progress,
  };
  const { failure } = await agent(task, {
    thinking: () => log.activity("thinking"),
    tool: (name, input) => log.tool(name, input),
    says: (text) => {
      log.end();
      report.says(text);
    },
  });
  log.end();
  report.end();
  if (failure !== undefined) {
    err(`gg: failed to generate: ${failure}\n`);
    return EXIT_FAILURE;
  }
  if (options.needsSummary === true && !report.summarised) {
    err(`gg: failed to generate: ${NO_SUMMARY}\n`);
    return EXIT_FAILURE;
  }
  return report.failed ? EXIT_FAILURE : EXIT_OK;
}
