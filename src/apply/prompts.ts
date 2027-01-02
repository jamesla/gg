// The instructions gg apply gives its agent to generate src from the planned specs.
// spec: cli-apply-apply-1.1, cli-apply-apply-1.1.1, cli-apply-apply-1.1.2, cli-apply-apply-1.1.3, cli-apply-apply-1.1.4
// spec: cli-apply-apply-1.1.5, cli-apply-apply-1.1.6, cli-apply-apply-1.1.7, cli-apply-apply-1.1.8, cli-apply-apply-1.1.9
// spec: cli-apply-apply-1.1.10, cli-apply-apply-1.1.11, cli-apply-apply-1.1.12, cli-apply-apply-1.3, cli-apply-apply-1.15, cli-apply-apply-1.16
import { itemIdOf, type SpecItem } from "../specs/specs.ts";

export const STANDARDS = `Coding standards, where the specs are silent (a spec that says otherwise wins):
- 100% unit test coverage
- src follows twelve-factor app principles: config from environment variables, logs to stdout
- never implement scripts unless the human has specifically requested it (no .sh, .py or other script files, nor files starting with #!)
- code lives in ./src
- tests live in ./tests: unit tests, bdds under tests/bdd and evals in tests/evals/evals.json
- the README documents the system well enough to open source it, including every command, option and behaviour
- never implement options not listed in a feature's options section
- each eval stays within the configured token limit: eval_tokens in .gg.yaml, 5000 when unset
- any skills written follow the agentskills.io format and use progressive disclosure
- evals and bdds run against stubbed endpoints, never real ones
- src, unit tests and evals reference the spec item they implement in a comment by its id, e.g. \`spec: cli-plan-plan-1.4\`, several ids comma separated
- unit tests, bdds and evals run only through \`gg test\`; never write a custom harness`;

export const RULES = `Rules:
- never write to ./specs or specs.lock: the specs are the source of truth
- fix src, never weaken, delete or skip a test, scenario or assertion to get a pass
- when a bdd or step definition fails for a reason no implementation could fix, rewrite it without weakening what it asserts, then rerun
- regenerate deleted files from the specs rather than restoring them (no git checkout, restore or stash)
- before writing code against a third-party library, confirm its package name and current API from its documentation
- update existing files in place; leave files that already satisfy the specs alone`;

export const REPORT = `Reporting:
- every message before the summary is one plain sentence on a single line
- when asked for a progress overview, answer with one line starting with \`>> \`
- report each blocker as its own message of several lines: a heading (\`# conflict\` for spec items that cannot all be satisfied, \`# unsatisfiable\` for one that cannot be satisfied, \`# blocker\` for anything else), a line per spec item as \`<spec-file>:<line> <number> <item text>\`, then \`why: <reason>\` and \`failing: <bdd file>: <scenario name>\` (or \`failing: none\`)
- the last line of your final message is the summary, with nothing after it:
  Generate: <success|failure>. <n> specs generated, <n> files changed, <n> scenarios passed, <n> failed, <n> iterations.`;

const itemLine = (item: SpecItem) => `- ${itemIdOf(item)} (${item.file}:${item.line}) ${item.text}`;

export function generatePrompt(planned: SpecItem[], removed: string[], specs: string[], full: boolean): string {
  return `Implement the planned spec items: make src match the specs. specs.lock and \`gg state ls\` say which items are planned.

Read README.md and every spec file under ./specs in full, and the bdd of each under tests/bdd/features.
The language, libraries and build tooling come from the specs.

The planned items:
${planned.map(itemLine).join("\n") || "(none)"}

Items to remove: remove the src and unit tests that reference only them, and their references and step definitions elsewhere:
${removed.map((id) => `- ${id}`).join("\n") || "(none)"}

Tests to run with \`gg test\`: ${full ? "the full regression suite" : `those of ${specs.join(", ") || "no spec"}`}.
Run them, read failures, fix src and rerun until every test passes; stop and report when the same failure survives three attempts.

${STANDARDS}

${RULES}

${REPORT}`;
}

export function reworkPrompt(failures: string): string {
  return `gg test failed after your changes:

${failures}

Fix src; rewrite a bdd or step definition only when no implementation could make it pass, without weakening what it asserts. Rerun \`gg test\`, then end with the summary line.`;
}

export const SUMMARY_PROMPT = "You stopped without the summary line. Finish the work, then end with the summary line.";
