// Has an agent write the bdds, evals and step definitions of planned spec items.
// spec: cli-plan-plan-1.6, cli-apply-apply-1.12, cli-apply-apply-1.14, specs-1.4
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Agent } from "../agent/agent.ts";
import { itemIdOf, type SpecItem } from "../specs/specs.ts";
import { featureFiles, listScenarios, scenariosOf } from "../test/bdd.ts";
import { EVALS_FILE, readEvals } from "../test/evals.ts";

export type Step = "bdds" | "evals" | "step definitions";
export const STEPS: Step[] = ["bdds", "evals", "step definitions"];

/** The feature file a spec file's bdds live in, e.g. tests/bdd/features/cli/plan/plan.feature. */
export function featureOf(specFile: string): string {
  return `tests/bdd/features/${specFile.replace(/^specs\//, "").replace(/\.md$/, "")}.feature`;
}

export const isEvalItem = (item: SpecItem) => !item.heading && item.section === "evals";
export const isBddItem = (item: SpecItem) => !item.heading && item.section !== "evals";

function line(item: SpecItem): string {
  return `- ${itemIdOf(item)} (${item.file}:${item.line}) ${item.text}`;
}

export interface Gaps {
  bdds: SpecItem[];
  evals: SpecItem[];
}

/** The planned items with no bdd scenario tagged with their id, and the eval items with no eval. */
export function gapsOf(root: string, planned: SpecItem[]): Gaps {
  const tags = new Set(listScenarios(root).flatMap((s) => s.tags));
  const evals = new Set(readEvals(root).map((e) => e.spec));
  return {
    bdds: planned.filter((item) => isBddItem(item) && !tags.has(itemIdOf(item))),
    evals: planned.filter((item) => isEvalItem(item) && !evals.has(itemIdOf(item))),
  };
}

const CONVENTIONS = `Conventions:
- bdds are gherkin, one feature file per spec file at tests/bdd/features/<spec path>.feature, mirroring the spec's path under specs/
- each scenario is tagged with the id of the spec item it covers, e.g. @cli-plan-plan-1.4
- evals live in ${EVALS_FILE} as {"evals": [{"id": <n>, "spec": "<item id>", "prompt": "<what to show and its pass condition>"}]}, one per eval item
- each eval stays within the configured token limit (eval_tokens in .gg.yaml, 5000 when unset)
- step definitions live under tests/bdd/steps, imported by tests/bdd/main.ts, and import from "@cucumber/cucumber"
- bdds and evals run against stubbed endpoints, never real ones; a scenario whose result depends on how a stubbed endpoint would really behave is tagged @stubbed, and such an eval's prompt ends with " # stubbed"
- they run only through \`gg test\`; never write a custom harness
- never write to ./specs or specs.lock, and never change src`;

export function stepPrompt(step: Step, planned: SpecItem[], gaps: Gaps, existing: string): string {
  const items = planned.map(line).join("\n") || "(none)";
  if (step === "bdds") {
    return `Write the bdds of the planned spec items.

The planned items:
${items}

Items with no bdd yet, each needing a scenario tagged with its id:
${gaps.bdds.map(line).join("\n") || "(none)"}

Rewrite any existing bdd that contradicts a planned item or a file it references; leave the others alone.
The existing bdds of these specs:
${existing || "(none)"}

An item that cannot be tested as behaviour gets no scenario: say so in one line.

${CONVENTIONS}

Reply with one short line per change.`;
  }
  if (step === "evals") {
    return `Write the evals of the planned eval items into ${EVALS_FILE}.

Eval items with no eval yet:
${gaps.evals.map(line).join("\n") || "(none)"}

Rewrite any existing eval that contradicts a planned item.

${CONVENTIONS}

Reply with one short line per change.`;
  }
  return `Write the step definitions the bdds use that are missing, and rewrite those contradicting a planned item.
Every step of every scenario under tests/bdd/features must have a definition.

${CONVENTIONS}

Reply with one short line per change.`;
}

/** The existing feature files of the specs of `items`, for the agent to check for contradictions. */
export function existingBdds(root: string, items: SpecItem[]): string {
  const features = [...new Set(items.map((i) => featureOf(i.file)))].filter((f) => existsSync(join(root, f)));
  return features.map((f) => `=== ${f}\n${readFileSync(join(root, f), "utf8").trim()}`).join("\n\n");
}

function tsFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return tsFiles(full);
    return /\.(ts|js|mjs)$/.test(name) ? [full] : [];
  });
}

export interface Counts {
  bdds: number;
  evals: number;
  steps: number;
}

export function countTests(root: string): Counts {
  const bdds = featureFiles(root).reduce(
    (n, f) => n + scenariosOf(f, readFileSync(join(root, f), "utf8")).length,
    0,
  );
  const steps = tsFiles(join(root, "tests", "bdd")).reduce(
    (n, f) => n + (readFileSync(f, "utf8").match(/\b(Given|When|Then)\s*\(/g)?.length ?? 0),
    0,
  );
  return { bdds, evals: readEvals(root).length, steps };
}

/** Prompts the agent through each step, telling `onStep` as each starts and finishes. */
export async function writeTests(
  root: string,
  agent: Agent,
  planned: SpecItem[],
  onStep: (step: Step, done: boolean) => void,
): Promise<void> {
  const gaps = gapsOf(root, planned);
  const existing = existingBdds(root, planned);
  for (const step of STEPS) {
    onStep(step, false);
    await agent.prompt(stepPrompt(step, planned, gaps, existing));
    onStep(step, true);
  }
}
