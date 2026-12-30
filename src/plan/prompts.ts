// The prompts plan writes for the eval items of the specs: each eval item that the evals data,
// `tests/evals/evals.json`, gives no prompt gets one, named by its id, as bdd tags name items.
// What the evals data holds already is kept as it is.
// spec: cli-plan-plan-1.24

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { EVALS_DATA, evalPrompts, readEvalsData, type SpecEval, specEvals } from "../test/graded";

/** The prompt plan writes for the eval item `found`: to show, in the project, what the item says. spec: cli-plan-plan-1.24 */
export function promptFor(found: SpecEval): string {
  return `In this project, show that it ${found.description}. Run what you need to, then reply with what you found.`;
}

/**
 * Writes a prompt to the evals data of the project `root` for each eval item of its specs
 * that has none, keeping what the evals data holds. Returns how many prompts it wrote.
 * spec: cli-plan-plan-1.24
 */
export function writePrompts(root: string): number {
  const given = evalPrompts(root);
  const missing = specEvals(root).filter((found) => !given.has(found.id) && found.description !== "");
  if (missing.length === 0) {
    return 0;
  }
  const { data, evals } = readEvalsData(root);
  const ids = evals.map(({ id }) => (typeof id === "number" ? id : 0));
  let next = Math.max(0, ...ids);
  const added = missing.map((found) => ({ id: ++next, spec: found.id, prompt: promptFor(found) }));
  const file = join(root, EVALS_DATA);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ ...data, evals: [...evals, ...added] }, null, 2)}\n`);
  return added.length;
}
