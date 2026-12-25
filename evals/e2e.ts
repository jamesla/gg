// The evals of gg: a full runthrough of creating a hello world app with the built gg binary,
// against the real model. A standalone harness, run by `make evals`, and no part of the bdds.

import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The project the evals are of. */
const PROJECT = join(import.meta.dirname, "..");
/** The gg binary `make build` builds: the evals run it, and nothing in its place. */
const GG = join(PROJECT, "result/bin/gg");
/** How many times the runthrough runs `gg lint --fix` before giving up on clearing its issues. */
const LINT_RUNS = 5;

/** The specs of the hello world app the runthrough writes to the scaffolded file. */
const HELLO_WORLD = `# my-new-feature

prints hello world

## 1. requirements
- 1.1 running the app prints "hello world"
`;

/** The summary line of the generate skill, as specs/gg/generate.md 3.1 shows it. */
const SUMMARY = /^Generate: success\. \d+ specs generated, \d+ files changed, \d+ scenarios passed, \d+ failed, \d+ iterations\.$/;

interface Finished {
  stdout: string;
  stderr: string;
  code: number | null;
}

/**
 * Runs a command in `cwd` with `input` on its stdin, echoing its output to stderr as it
 * comes, so that a long run shows its progress. The environment is the harness's own: the
 * model gg talks to is the real one.
 */
function run(command: string, args: string[], cwd: string, input = ""): Promise<Finished> {
  console.error(`$ ${[command, ...args].join(" ")}`);
  const child = spawn(command, args, { cwd, env: process.env });
  const result = { stdout: "", stderr: "", code: null as number | null };
  child.stdout.on("data", (chunk) => {
    result.stdout += chunk;
    process.stderr.write(chunk);
  });
  child.stderr.on("data", (chunk) => {
    result.stderr += chunk;
    process.stderr.write(chunk);
  });
  child.stdin.on("error", () => {});
  child.stdin.end(input);
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve({ ...result, code }));
  });
}

/** Runs the gg binary, and fails unless it exits with 0. */
async function gg(args: string[], cwd: string, input = ""): Promise<Finished> {
  const finished = await run(GG, args, cwd, input);
  if (finished.code !== 0) {
    throw new Error(`gg ${args.join(" ")} exited with ${finished.code}`);
  }
  return finished;
}

/**
 * Checks the output of `gg generate` against specs/gg/generate.md 3.1: only `⏺`-prefixed
 * progress lines, then an empty line and the summary line, with nothing after it.
 */
export function checkGenerateOutput(stdout: string): void {
  const lines = stdout.replace(/\n$/, "").split("\n");
  const summary = lines.pop() ?? "";
  if (!SUMMARY.test(summary)) {
    throw new Error(`the last line is not a successful summary line: ${JSON.stringify(summary)}`);
  }
  if (lines.pop() !== "") {
    throw new Error("the summary line does not follow an empty line");
  }
  const other = lines.filter((line) => !line.startsWith("⏺ "));
  if (other.length > 0) {
    throw new Error(`the output holds lines that are not progress lines: ${JSON.stringify(other)}`);
  }
}

/** The evals of specs/evals.md section 2, by number, with what each verifies. */
const EVALS: [string, string][] = [
  ["2.1", "verifies that generate output matches spec"],
  ["2.2", "the evals are a standalone harness in evals/, separate from the bdd suite"],
];

/** A table of which evals of specs/evals.md section 2 passed and which failed, as `passed` says. */
export function evalsTable(passed: Record<string, boolean>): string {
  const rows = EVALS.map(([number, description]) => `${number.padEnd(6)}${(passed[number] ? "passed" : "failed").padEnd(8)}${description}`);
  return `${["EVAL  RESULT  DESCRIPTION", ...rows].join("\n")}\n`;
}

interface Step {
  name: string;
  run(): Promise<void>;
}

/** The project directory of the runthrough, which the first step creates. */
let dir = "";
/** The output of `gg generate`, which the last step checks. */
let generated = "";

/** The steps of the runthrough, in the order they run. */
const STEPS: Step[] = [
  {
    name: "Create a temporary directory",
    run: async () => {
      const created = await run("mktemp", ["-d"], PROJECT);
      dir = created.stdout.trim();
      if (created.code !== 0 || !existsSync(dir)) {
        throw new Error("mktemp -d did not create a directory");
      }
    },
  },
  {
    name: "Initialise gg",
    run: async () => {
      await gg(["init"], dir);
    },
  },
  {
    name: "Add a feature",
    run: async () => {
      await gg(["scaffold", "my-new-feature"], dir);
      if (!existsSync(join(dir, "specs/my-new-feature.md"))) {
        throw new Error(`gg scaffold did not create specs/my-new-feature.md`);
      }
    },
  },
  {
    name: "Write the specs",
    run: async () => {
      writeFileSync(join(dir, "specs/my-new-feature.md"), HELLO_WORLD);
    },
  },
  {
    name: "Lint the specs",
    run: async () => {
      // Each run accepts every fix suggested, until a run suggests none.
      for (let runs = 0; runs < LINT_RUNS; runs++) {
        const linted = await gg(["lint", "--fix"], dir, "y".repeat(100));
        if (linted.stdout.includes("No fixes suggested.")) {
          return;
        }
      }
      throw new Error(`gg lint --fix still suggested fixes after ${LINT_RUNS} runs`);
    },
  },
  {
    name: "Generate the app",
    run: async () => {
      generated = (await gg(["generate"], dir)).stdout;
    },
  },
  {
    name: "Check the generate output",
    run: async () => {
      checkGenerateOutput(generated);
    },
  },
];

/** Shows the results, with the table of which evals passed between what came before and the summary. */
function report(before: string, passed: Record<string, boolean>, summary: string): void {
  console.log(before);
  console.log(evalsTable(passed));
  console.log(summary);
}

/** Runs the steps in order, stopping at the first that fails, and reports each. */
async function main(): Promise<number> {
  if (!existsSync(GG)) {
    report(
      `The gg binary ${GG} does not exist: run \`make build\` first.`,
      { "2.1": false, "2.2": import.meta.main },
      `Evals: failure. 0 of ${STEPS.length} steps passed.`,
    );
    return 1;
  }
  const steps: string[] = [];
  let passed = 0;
  for (const step of STEPS) {
    if (steps.length > passed) {
      steps.push(`- ${step.name}: not run`);
      continue;
    }
    try {
      await step.run();
      passed++;
      steps.push(`- ${step.name}: passed`);
    } catch (error) {
      steps.push(`- ${step.name}: failed, ${(error as Error).message}`);
    }
  }
  const result = passed === STEPS.length ? "success" : "failure";
  report(
    `${steps.join("\n")}\nProject directory: ${dir}`,
    // 2.1 passes when the generate output was checked and matched; 2.2 since the harness runs on its own.
    { "2.1": passed === STEPS.length, "2.2": import.meta.main },
    `Evals: ${result}. ${passed} of ${STEPS.length} steps passed.`,
  );
  return passed === STEPS.length ? 0 : 1;
}

if (import.meta.main) {
  process.exit(await main());
}
