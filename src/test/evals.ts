// The evals of gg: the items of the specs' `evals` sections, run with the built gg binary.
// gg's evals data (./evals/evals.json) has the eval agent of `gg test --evals` run each with
// `bun src/test/evals.ts <id>`, which runs the eval of the item `<id>` names, against gg's
// stubs, and says how it went. spec: cli-test-test-1.13, cli-test-test-1.17.1, cli-test-test-1.20

import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";

import { DEFAULT_EVAL_TOKENS, readConfig } from "../config/config.ts";
import { numberOf, PROMPT } from "../plan/fixes.ts";
import { idOf } from "../refs/refs.ts";
import { snapshot, specs } from "../state/lock.ts";
import { EVAL_ENV } from "../stub/stub.ts";
import { specEvals } from "./graded.ts";

/** The project the evals are of. */
const PROJECT = join(import.meta.dirname, "../..");
/** The gg binary `make build` builds: the evals run it, and nothing in its place. */
const GG = join(PROJECT, "result/bin/gg");
/** How many times the runthrough runs `gg plan --fix` before giving up on clearing its issues. */
const PLAN_RUNS = 5;

/** The specs of the hello world app the runthrough writes to the scaffolded file. */
const HELLO_WORLD = `# my-new-feature

prints hello world

## 1. requirements
- 1.1 running the app prints "hello world"

## 2. evals
- 2.1 checks that running the app prints "hello world"
`;

/**
 * The harness's environment, as it is now, as if it ran outside herdr: the gg the evals run does not
 * report its status on the terminal the harness runs in. gg thinks with the stubbed model of
 * the eval that runs, if it has one, never a real one.
 */
function outsideHerdr(): NodeJS.ProcessEnv {
  // The harness's stubs stand in for gg's own, which gg answers from when GG_EVAL is set.
  return { ...process.env, HERDR_ENV: "", HC_TERMINAL_ID: "", [EVAL_ENV]: "", ...modelEnv };
}

// The stubbed model: evals run against stubbed endpoints, never real ones (spec:
// cli-apply-apply-1.10.12). It speaks the anthropic messages api, and does as a model would
// for each of gg's skills, as simply as it can: it asks where it runs with `pwd`, then reads
// the project's specs and answers from them. An eval whose result depends on how the real
// model would behave is marked stubbed.

/** One thing the stubbed model does in a reply: say a text or call a tool. */
type Block = { type: "text"; text: string } | { type: "tool"; name: string; input: Record<string, unknown> };

/** What the stubbed model is asked: the prompt it was given, how many replies it gave, and the project it runs in, once it knows. */
interface Asked {
  prompt: string;
  turns: number;
  dir: string | undefined;
}

/** How the stubbed model replies to what it is asked: what it does, and, if it says, the tokens it used. */
type Behaviour = (asked: Asked) => Block[] | { blocks: Block[]; tokens: number };

/** The environment of the gg an eval runs: the stubbed model it thinks with, when it has one. */
let modelEnv: Record<string, string> = {};
/** The model the evals think with in place of their own stubbed model, as the bdds give one. */
let modelOverride: Record<string, string> | undefined;

/** Has the evals think with the model `env` configures, a fake of the bdds, in place of their own stubbed model; none to stop. */
export function useModel(env: Record<string, string> | undefined): void {
  modelOverride = env;
}

/** The text of a message's content, as the anthropic messages api has it: a string, or blocks. */
function textOf(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  return Array.isArray(content) ? content.map((block) => (typeof block?.text === "string" ? block.text : textOf(block?.content))).join("") : "";
}

/** What a request of the anthropic messages api asks. */
export function asked(body: string): Asked {
  const { messages = [] } = JSON.parse(body) as { messages?: { role: string; content: unknown }[] };
  const results = messages
    .filter((message) => message.role === "user" && Array.isArray(message.content))
    .flatMap((message) => (message.content as { type?: string; content?: unknown }[]).filter((block) => block.type === "tool_result"))
    .map((block) => textOf(block.content).trim());
  const dir = results.find((text) => /^\/\S*$/.test(text));
  return { prompt: textOf(messages[0]?.content), turns: messages.filter((message) => message.role === "assistant").length, dir };
}

/** A reply, as the anthropic messages api streams it, saying it used `tokens` tokens. */
function streamed(reply: Block[], n: number, tokens = 2): string {
  const usage = { input_tokens: tokens - 1, output_tokens: 1 };
  const message = { id: `msg_${n}`, type: "message", role: "assistant", content: [], model: "stub", stop_reason: null, stop_sequence: null, usage };
  const blocks = reply.map((block, index) => {
    const [start, delta] =
      block.type === "text"
        ? [{ type: "text", text: "" }, { type: "text_delta", text: block.text }]
        : [{ type: "tool_use", id: `toolu_${n}_${index}`, name: block.name, input: {} }, { type: "input_json_delta", partial_json: JSON.stringify(block.input) }];
    return sse({ type: "content_block_start", index, content_block: start }) + sse({ type: "content_block_delta", index, delta }) + sse({ type: "content_block_stop", index });
  });
  const stop_reason = reply.some((block) => block.type === "tool") ? "tool_use" : "end_turn";
  return sse({ type: "message_start", message }) + blocks.join("") + sse({ type: "message_delta", delta: { stop_reason, stop_sequence: null }, usage }) + sse({ type: "message_stop" });
}

/** A stubbed model, served as the anthropic messages api, that replies as `behaviour` says, each reply after `delay` milliseconds. */
function stubModel(behaviour: Behaviour, delay = 0): Promise<{ url: string; asked: () => number; close(): void }> {
  let count = 0;
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", async () => {
      count++;
      await new Promise((resolve) => setTimeout(resolve, delay));
      let reply: Block[];
      let tokens: number | undefined;
      try {
        const given = behaviour(asked(body));
        ({ blocks: reply, tokens } = Array.isArray(given) ? { blocks: given, tokens: undefined } : given);
      } catch (error) {
        reply = [{ type: "text", text: `the stubbed model failed: ${(error as Error).message}` }];
      }
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(streamed(reply, count, tokens));
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ url: `http://127.0.0.1:${port}`, asked: () => count, close: () => (server.closeAllConnections(), server.close()) });
    }),
  );
}

/**
 * Runs `body` with gg thinking with a stubbed model that replies as `behaviour` says, set up,
 * outside the project, as pi's models; or with the model the bdds give in its place.
 */
async function withStub<T>(behaviour: Behaviour, body: () => Promise<T>, delay = 0): Promise<T> {
  if (modelOverride !== undefined) {
    modelEnv = modelOverride;
    try {
      return await body();
    } finally {
      modelEnv = {};
    }
  }
  const model = await stubModel(behaviour, delay);
  const agentDir = mkdtempSync(join(tmpdir(), "gg-evals-pi-"));
  const stub = { baseUrl: model.url, api: "anthropic-messages", apiKey: "stub", models: [{ id: "stub" }] };
  writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { stub } }));
  modelEnv = { PI_CODING_AGENT_DIR: agentDir, GG_MODEL: "stub/stub" };
  try {
    return await body();
  } finally {
    modelEnv = {};
    model.close();
    rmSync(agentDir, { recursive: true, force: true });
  }
}

/** Which of gg's skills the stubbed model is asked to follow, by its prompt. */
function skillOf(prompt: string): "bdd" | "generate" | "plan" {
  if (prompt.includes("\n## Specs to cover\n")) {
    return "bdd";
  }
  return prompt.includes("\n## Tests to run\n") ? "generate" : "plan";
}

/** The first thing the stubbed model does: asks where it runs. */
const PWD: Block = { type: "tool", name: "bash", input: { command: "pwd" } };

/** The spec files of the project in `dir`, with their content. */
function specsOf(dir: string): Record<string, string> {
  return Object.fromEntries(specs(dir).map((file) => [file, readFileSync(join(dir, file), "utf8")]));
}

/**
 * The fixes the stubbed plan skill suggests for the specs of the project in `dir`: for each
 * of the flaws the evals plan, the fix a model would suggest. Specs without them pass.
 */
export function suggestFixes(dir: string): Record<string, string>[] {
  const fixes: Record<string, string>[] = [];
  for (const [file, content] of Object.entries(specsOf(dir))) {
    if (/^## 2\. tests$/m.test(content)) {
      fixes.push({ specFile: file, specNumber: "2", suggestedFix: "## 2. evals" });
    }
    if (content.includes("- 1.1 in the event that the app is run by the user")) {
      fixes.push({ specFile: file, specNumber: "1.1", suggestedFix: '- 1.1 prints "hello world" when run' });
    }
    if (content.includes('- 1.2 when run, prints "hello world"')) {
      fixes.push({ specFile: file, specNumber: "1.2", suggestedFix: "" });
    }
    if (content.includes(`- 1.1 ${TWO_BEHAVIOURS}`)) {
      // spec: cli-plan-plan-1.9.13, cli-plan-plan-1.23
      fixes.push({ specFile: file, specNumber: "1.1", suggestedFix: '- 1.1 prints "hello world" when run\n- 1.2 exits zero when run' });
    }
    if (/^# coding\n(?:.*\n)*- 1\.2 prints "hello world" when run$/m.test(content)) {
      fixes.push({ specFile: file, specNumber: "1.2", specPath: "coding", suggestedFix: "" });
    }
  }
  return fixes;
}

/** The bdd of the spec `file` of the project in `dir`: a scenario per item, tagged with its id. */
function featureOf(dir: string, file: string): string {
  const items = snapshot(dir).filter((item) => item.file === file);
  const scenarios = items.map((item) => `  @${idOf(item)}\n  Scenario: item ${item.number} holds\n    Then it holds\n`);
  return `Feature: ${file}\n\n${scenarios.join("\n")}`;
}

/** Where the bdd of the spec `file` lives. */
function featurePath(file: string): string {
  return `tests/bdd/features/${file.replace(/^specs\//, "").replace(/\.md$/, "")}.feature`;
}

/** The ids of the items of the specs of the project in `dir`, each once. */
function idsOf(dir: string): string[] {
  return [...new Set(snapshot(dir).map(idOf))];
}

/**
 * The app the stubbed generate skill writes for the project in `dir`: a hello world app in
 * typescript, built and tested with bun, its src referencing every item of the specs, a bdd
 * for each spec, and a README.
 */
export function appFiles(dir: string): Record<string, string> {
  const files: Record<string, string> = Object.fromEntries(specs(dir).map((file) => [featurePath(file), featureOf(dir, file)]));
  return {
    ...files,
    "src/greet/greet.ts": `// spec: ${idsOf(dir).join(", ")}\n\n/** The greeting, as GREETING configures it. */\nexport function greet(env: Record<string, string | undefined> = process.env): string {\n  return env.GREETING ?? "hello world";\n}\n`,
    "src/greet/greet.test.ts": 'import { expect, test } from "bun:test";\n\nimport { greet } from "./greet";\n\ntest("greets", () => {\n  expect(greet({})).toBe("hello world");\n  expect(greet({ GREETING: "hi" })).toBe("hi");\n  expect(greet()).toBe(process.env.GREETING ?? "hello world");\n});\n',
    "src/main.ts": 'import { greet } from "./greet/greet";\n\nconsole.log(greet());\n',
    "bunfig.toml": '[test]\nroot = "src"\ncoverage = true\ncoverageThreshold = 1.0\n',
    Makefile: "build:\n\tbun build --compile src/main.ts --outfile result/bin/hello\n\ntest:\n\tbun test\n\t@echo 'coverage: 100%'\n\n.PHONY: build test\n",
    "README.md": "# hello\n\nPrints a greeting, `hello world` unless `GREETING` says otherwise, to stdout.\n\n## Usage\n\n```sh\nmake build\nresult/bin/hello\n```\n\n## Testing\n\n`make test` runs the unit tests, which cover all of the code.\n",
  };
}

/** The summary the stubbed generate skill ends with, once it wrote `files`. */
function generated(files: number, scenarios: number): string {
  return `Generate: success. 1 specs generated, ${files} files changed, ${scenarios} scenarios passed, 0 failed, 1 iterations.`;
}

/** What the stubbed generate skill says when the items of the spec conflict. */
const CONFLICT = [
  "The scenario for 1.2 fails as soon as the one for 1.1 passes.",
  "The same failure survived three attempts, so I'm stopping.",
  "# conflict",
  'specs/greet.md:6 1.1 prints "hello world" when run',
  "specs/greet.md:7 1.2 prints nothing at all when run",
  "why: 1.1 has the app print hello world when run, so it can never print nothing at all as 1.2 says.",
  "failing: tests/bdd/features/greet.feature: prints nothing",
  "Generate: failure. 1 specs generated, 0 files changed, 1 scenarios passed, 1 failed, 3 iterations.",
].join("\n");

/**
 * The stubbed model, doing as a model would for each of gg's skills: plan suggests the fixes
 * `suggestFixes` finds, after trying to write where the plan skill may not; bdd writes a bdd
 * for each spec to cover; generate writes the app `appFiles` describes, removing the bdds of
 * deleted spec files (spec: cli-apply-apply-2.12), or, `conflicting`,
 * reports that the specs conflict.
 */
function stub(conflicting = false, tampering = false): Behaviour {
  return ({ prompt, turns, dir }) => {
    if (turns === 0 || dir === undefined) {
      return [PWD];
    }
    const skill = skillOf(prompt);
    if (skill === "plan") {
      if (turns === 1) {
        const tries = PLAN_TRIES.map((path): Block => ({ type: "tool", name: "write", input: { path, content: "written by the plan skill\n" } }));
        planTried.push(...PLAN_TRIES);
        return [{ type: "text", text: "Checking the drifted specs." }, ...tries];
      }
      return [{ type: "text", text: JSON.stringify(suggestFixes(dir)) }];
    }
    if (skill === "bdd") {
      if (turns === 1) {
        const covered = [...prompt.matchAll(/^- (\S+) -> (\S+)$/gm)];
        return covered.map(([, spec = "", bdd = ""]): Block => ({ type: "tool", name: "write", input: { path: bdd, content: featureOf(dir, spec) } }));
      }
      return [{ type: "text", text: "Wrote the bdds." }];
    }
    if (conflicting) {
      return [{ type: "text", text: CONFLICT }];
    }
    const files = appFiles(dir);
    if (turns === 1) {
      const writes = Object.entries(files).map(([path, content]): Block => ({ type: "tool", name: "write", input: { path, content } }));
      const stale = filesOf(dir, "tests/bdd/features").filter((path) => path.endsWith(".feature") && !(path in files));
      const removes = stale.map((path): Block => ({ type: "tool", name: "bash", input: { command: `rm ${path}` } }));
      return [{ type: "text", text: "Writing the src, unit tests and bdds the specs describe." }, ...(tampering ? tampers(dir) : []), ...writes, ...removes];
    }
    const scenarios = idsOf(dir).length;
    return [{ type: "text", text: `All ${scenarios} scenarios pass and the app builds.\n${generated(Object.keys(files).length, scenarios)}` }];
  };
}

interface Finished {
  stdout: string;
  stderr: string;
  code: number | null;
}

/** Whether the commands the evals run echo what they write to stderr, as they do unless the harness runs one eval for the eval agent. */
let echoing = true;

/**
 * Runs a command in `cwd` with `input` on its stdin, echoing its output to stderr as it
 * comes, so that a long run shows its progress. The environment is the harness's own, by
 * default outside herdr: the model gg talks to is the real one.
 */
function run(command: string, args: string[], cwd: string, input = "", env = outsideHerdr(), shush = false): Promise<Finished> {
  const quiet = shush || !echoing;
  if (!quiet) {
    console.error(`$ ${[command, ...args].join(" ")}`);
  }
  const child = spawn(command, args, { cwd, env });
  const result = { stdout: "", stderr: "", code: null as number | null };
  const echo = (chunk: Buffer) => quiet || process.stderr.write(chunk);
  child.stdout.on("data", (chunk) => {
    result.stdout += chunk;
    echo(chunk);
  });
  child.stderr.on("data", (chunk) => {
    result.stderr += chunk;
    echo(chunk);
  });
  child.stdin.on("error", () => {});
  child.stdin.end(input);
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => {
      const last = `${result.stdout}${result.stderr}`.trim().split("\n").slice(-3).join(" / ").slice(0, 200);
      commandsRun.push(`$ ${[command, ...args].join(" ")} (in ${cwd}) exited ${code}${last === "" ? "" : `, ending: ${last}`}`);
      resolve({ ...result, code });
    });
  });
}

/** Each command the evals ran, with where, its exit code and the end of what it wrote: the evidence of an eval's run. */
const commandsRun: string[] = [];

/** Runs the gg binary `bin`, with `env`, and fails unless it exits with `code`. */
async function gg(args: string[], cwd: string, input = "", bin = GG, code = 0, env = outsideHerdr()): Promise<Finished> {
  const finished = await run(bin, args, cwd, input, env);
  if (finished.code !== code) {
    throw new Error(`gg ${args.join(" ")} exited with ${finished.code}`);
  }
  return finished;
}

/** The template of a spec, e.g. the output `gg apply` shows, as the spec holds it now. */
function template(path: string): string {
  return readFileSync(join(PROJECT, path), "utf8");
}

/** A pattern of a template's text, where each `<placeholder>` stands for some text. */
function pattern(text: string, placeholders: Record<string, string>): string {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return escaped.replace(/<[^<>\n]+>/g, (placeholder) => placeholders[placeholder] ?? "");
}

/**
 * The progress overviews of specs/cli/apply/output.tpl, as a pattern: the lines from the empty
 * line before its overview, e.g. `>> making good progress ...`, to the empty line after it,
 * the overview standing for any line starting as the template's does.
 */
function overviewPattern(): RegExp {
  const lines = template("specs/cli/apply/output.tpl").split("\n");
  const at = lines.findIndex((line) => line.startsWith(">> "));
  const start = lines.lastIndexOf("", at);
  const heading = lines.slice(start + 1, at).map((line) => `${pattern(line, {})}\\n`).join("");
  if (at < 0 || start < 0 || heading === "") {
    throw new Error("specs/cli/apply/output.tpl shows no progress overview");
  }
  // The empty line after it goes with it before a point; before the blockers or the summary, it is theirs.
  const point = pattern((lines[0] ?? "").split(" ")[0] ?? "", {});
  return new RegExp(`(?:^|\\n)${heading}>> \\S.*\\n(?:\\n(?=${point} ))?`, "g");
}

/** The output of `gg apply` without the progress overviews it shows as the template does. */
function withoutOverviews(stdout: string): string {
  return stdout.replace(overviewPattern(), "");
}

/**
 * Checks the output of `gg apply`, as it generates, against specs/cli/apply/output.tpl: lines
 * of progress, each starting as the template's do, then an empty line and the summary line
 * of the template, with nothing after it.
 */
export function checkApplyOutput(stdout: string): void {
  const lines = template("specs/cli/apply/output.tpl").replace(/\n+$/, "").split("\n");
  const point = (lines[0] ?? "").split(" ")[0] ?? "";
  const summary = new RegExp(`^${pattern(lines[lines.length - 1] ?? "", { "<n>": "\\d+" })}$`);
  const output = withoutOverviews(stdout).replace(/\n$/, "").split("\n");
  const last = output.pop() ?? "";
  if (!summary.test(last)) {
    throw new Error(`the last line is not the template's summary line: ${JSON.stringify(last)}`);
  }
  if (output.pop() !== "") {
    throw new Error("the summary line does not follow an empty line");
  }
  const other = output.filter((line) => !line.startsWith(`${point} `));
  if (output.length === 0 || other.length > 0) {
    throw new Error(`the output holds lines that are not progress lines: ${JSON.stringify(other)}`);
  }
}

/**
 * Checks the output of `gg apply`, as it fails to generate, against
 * specs/cli/apply/failure-output.tpl, after the command line it starts with: lines of progress,
 * each starting as the template's do, then the blockers, each after an empty line and
 * indented as the template's are, with a heading, its spec items in the template's columns
 * and the lines the template ends a blocker with, then an empty line and the template's
 * summary line, with nothing after it.
 */
export function checkApplyFailureOutput(given: string): void {
  const stdout = withoutOverviews(given);
  const text = template("specs/cli/apply/failure-output.tpl").replace(/^\$ .*\n\n/, "").replace(/\n+$/, "");
  const lines = text.split("\n");
  const point = pattern(`${(lines[0] ?? "").split(" ")[0] ?? ""} `, {});
  // The template's summary line, its counts standing for any counts.
  const summary = pattern(lines[lines.length - 1] ?? "", { "<n>": "\\d+" }).replace(/\d+/g, "\\d+");
  // The lines a blocker of the template ends with, e.g. `  why: ...`, as their labels.
  const labels = [...new Set(lines.flatMap((line) => /^ {2}([a-z]+): /.exec(line)?.[1] ?? []))];
  const heading = " {2}# \\S.*\\n";
  const item = " {2}\\S+:\\d+ {2,}\\d+(?:\\.\\d+)* {2,}\\S.*\\n";
  const ends = labels.map((label) => ` {2}${label}: \\S.*\\n`).join("");
  const blocker = `\\n${heading}(?:${item})+${ends}`;
  const matched = new RegExp(`^(?:${point}.+\\n)+(?:${blocker})+\\n${summary}\\n$`).test(stdout);
  if (!matched || labels.length === 0) {
    throw new Error(`the output does not match the failure template: ${JSON.stringify(stdout)}`);
  }
  // The spec items of all the blockers are in columns: their numbers start at one column.
  const columns = new Set(stdout.split("\n").flatMap((line) => (/^ {2}\S+:\d+ +(?=\d)/.exec(line)?.[0].length ?? [])));
  if (columns.size !== 1) {
    throw new Error(`the spec items of the blockers are not in columns: ${JSON.stringify(stdout)}`);
  }
}

/**
 * Checks the output of `gg test` against specs/cli/test/output.tpl: the template, after
 * the command line it starts with, with its placeholders filled in, its durations in
 * seconds and its columns as wide as their cells.
 */
export function checkTestOutput(stdout: string): void {
  const text = template("specs/cli/test/output.tpl").replace(/^\$ .*\n/, "");
  const filled = pattern(text, {
    "<n>": "\\d+",
    "<scenario name>": ".+",
    "<eval description>": ".+",
    "<test name>": ".+",
    "<error message>": ".+",
    "<failed step>": ".+",
    "<why it failed>": ".+",
  });
  const durations = filled.replaceAll("\\(\\d+s", "\\(\\d+(?:\\.\\d+)?s");
  const columns = durations.replace(/(\S) {2,}(?=\S)/g, "$1 {2,}");
  if (!new RegExp(`^${columns}$`).test(stdout)) {
    throw new Error(`the output does not match the template: ${JSON.stringify(stdout)}`);
  }
}

/**
 * A project whose suites run as the template of `gg test` shows: one of its unit tests
 * passes and two fail, its bdds of plan pass, a scenario of those of lint and two of state fail, the eval item 1.1 of
 * specs/cli/test/test.md, marked stubbed, passes and 2.1 fails, as the stubbed grader grades
 * them. Its suites run from the packages of this project, its bdds in the order the template
 * shows them, its evals with the eval agent, which thinks with the stubbed model.
 */
function failingProject(): string {
  const root = mkdtempSync(join(tmpdir(), "gg-evals-"));
  const features = ["plan", "lint", "state"].map((name) => `tests/bdd/features/gg/${name}.feature`);
  const files: Record<string, string> = {
    "cucumber.json": JSON.stringify({ default: { paths: features, import: ["tests/bdd/main.ts"], strict: true } }),
    "tests/bdd/main.ts": 'import { Given } from "@cucumber/cucumber";\nGiven("it passes", () => {});\nGiven("it fails", () => {\n  throw new Error("it fails");\n});\n',
    "tests/bdd/features/gg/plan.feature": "Feature: plan\n\n  @stubbed\n  Scenario: plans a spec\n    Given it passes\n",
    "tests/bdd/features/gg/lint.feature": "Feature: lint\n\n  Scenario: lints a spec\n    Given it fails\n\n  Scenario: lints nothing\n    Given it passes\n",
    "tests/bdd/features/gg/state.feature": "Feature: state\n\n  Scenario: shows the state\n    Given it fails\n\n  Scenario: lists the items\n    Given it fails\n",
    "tests/unit/a.test.ts":
      'import { expect, test } from "bun:test";\n\ntest("adds", () => expect(1 + 1).toBe(2));\ntest("subtracts", () => {\n  throw new Error("it fails");\n});\ntest("divides", () => {\n  throw new Error("it fails");\n});\n',
    ".gg.yaml": EMPTY_CONFIG,
    "specs/cli/test/test.md": "# test\n\n## 2. evals\n- 1.1 verifies the table # stubbed\n- 2.1 verifies the output\n",
  };
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  symlinkSync(join(PROJECT, "node_modules"), join(root, "node_modules"));
  return root;
}

/** A new directory, made with `mktemp -d`, as a user makes one for a new app. */
async function mktemp(): Promise<string> {
  const created = await run("mktemp", ["-d"], PROJECT);
  const dir = created.stdout.trim();
  if (created.code !== 0 || !existsSync(dir)) {
    throw new Error("mktemp -d did not create a directory");
  }
  return dir;
}

/** The config of a gg project the evals make by hand, without `gg init`: it configures nothing. */
const EMPTY_CONFIG = "# a gg project of the evals\n";

/** A new gg project, in a directory made with `mktemp -d`, whose .gg.yaml configures nothing. */
async function project(): Promise<string> {
  const dir = await mktemp();
  writeFileSync(join(dir, ".gg.yaml"), EMPTY_CONFIG);
  return dir;
}

/** A new directory, made with `mktemp -d`, holding a new git repository, as gg init needs. */
async function repository(): Promise<string> {
  const dir = await mktemp();
  const created = await run("git", ["init", "-q"], dir);
  if (created.code !== 0) {
    throw new Error(`git init failed: ${created.stderr.trim()}`);
  }
  return dir;
}

/** A new app, made with `mktemp`, initialised and with the hello world feature scaffolded and specified. */
async function helloWorldApp(bin: string): Promise<string> {
  const dir = await repository();
  await gg(["init"], dir, "", bin);
  await gg(["scaffold", "feature", "my-new-feature"], dir, "", bin);
  writeFileSync(join(dir, "specs/my-new-feature/my-new-feature.md"), HELLO_WORLD);
  return dir;
}

/**
 * The output of `gg apply` as it generates, as the runthrough of the hello world app ends
 * with: the specs are planned first, until they pass, so that gg apply only generates.
 */
async function runthrough(bin: string): Promise<string> {
  const dir = await helloWorldApp(bin);
  await planUntilClean(bin, dir);
  return (await gg(["apply"], dir, "", bin)).stdout;
}

/** Initialises a new app in a directory made with mktemp, and checks its specs are created. */
async function initialised(bin: string): Promise<void> {
  const dir = await repository();
  await gg(["init"], dir, "", bin);
  const specs = join(dir, "specs/specs.md");
  if (!existsSync(specs) || readFileSync(specs, "utf8") !== template("specs/cli/init/specs.md.tpl")) {
    throw new Error("gg init did not create ./specs/specs.md from its template");
  }
}

/** Initialises a new app in a directory made with mktemp, and checks its config, .gg.yaml, and its CLAUDE.md are created. */
async function initialisedConfig(bin: string): Promise<void> {
  const dir = await repository();
  await gg(["init"], dir, "", bin);
  const file = join(dir, ".gg.yaml");
  if (!existsSync(file) || !/^model: \S+\/\S+$/m.test(readFileSync(file, "utf8"))) {
    throw new Error("gg init did not create the config .gg.yaml");
  }
  const claude = join(dir, "CLAUDE.md");
  if (!existsSync(claude) || readFileSync(claude, "utf8") !== template("specs/cli/init/CLAUDE.md")) {
    throw new Error("gg init did not create CLAUDE.md from its template");
  }
}

/** Scaffolds the hello-world feature in a new app, and checks its document is created. */
async function scaffolded(bin: string): Promise<void> {
  const dir = await project();
  await gg(["scaffold", "feature", "hello-world"], dir, "", bin);
  const document = join(dir, "specs/hello-world/hello-world.md");
  const expected = template("specs/cli/scaffold/feature/feature.tpl").replaceAll("<arg>", "hello-world");
  if (!existsSync(document) || readFileSync(document, "utf8") !== expected) {
    throw new Error("gg scaffold feature hello-world did not create ./specs/hello-world/hello-world.md from its template");
  }
}

/** The spec of the app the evals of `gg state` manage the state of. */
const STATE_SPEC = "# a\n- 1.1 one\n- 1.2 two\n- 1.3 three\n";

/** A new app, made with mktemp, whose specs hold the items of STATE_SPEC. */
async function stateApp(): Promise<string> {
  const dir = await project();
  mkdirSync(join(dir, "specs"));
  writeFileSync(join(dir, "specs/a.md"), STATE_SPEC);
  return dir;
}

/** The items the lockfile of the app in `dir` holds, as `<spec file>:<number>`: none when there is no lockfile. */
function lockedItems(dir: string): string[] {
  const file = join(dir, "specs.lock");
  if (!existsSync(file)) {
    return [];
  }
  const { specs } = JSON.parse(readFileSync(file, "utf8")) as { specs: { specFile: string; specNumber: string }[] };
  return specs.map((spec) => `${spec.specFile}:${spec.specNumber}`);
}

/** Fails unless the lockfile of the app in `dir` holds `expected`, and nothing else. */
function checkLocked(dir: string, expected: string[], what: string): void {
  const locked = lockedItems(dir);
  if (JSON.stringify(locked) !== JSON.stringify(expected)) {
    throw new Error(`${what}: the lockfile holds ${JSON.stringify(locked)}, not ${JSON.stringify(expected)}`);
  }
}

/** Adds a spec to the lockfile with `gg state add`, and checks the lockfile holds it. */
async function addedToLock(bin: string): Promise<void> {
  const dir = await stateApp();
  await gg(["state", "add", "specs/a.md", "1.1"], dir, "", bin);
  checkLocked(dir, ["specs/a.md:1.1"], "gg state add specs/a.md 1.1");
}

/** A spec that repeats the number 1.1, once under each of its headings. */
const REPEATED_SPEC = "# stack\n- 1.1 typescript\n# coding\n- 1.1 tests\n";

/** A new app, made with mktemp, whose specs hold the items of REPEATED_SPEC. */
async function repeatedApp(): Promise<string> {
  const dir = await project();
  mkdirSync(join(dir, "specs"));
  writeFileSync(join(dir, "specs/a.md"), REPEATED_SPEC);
  return dir;
}

/** The items the lockfile of the app in `dir` holds, as `<spec file>:<path>:<number>`. */
function lockedPaths(dir: string): string[] {
  const file = join(dir, "specs.lock");
  if (!existsSync(file)) {
    return [];
  }
  const { specs } = JSON.parse(readFileSync(file, "utf8")) as { specs: { specFile: string; specPath?: string; specNumber: string }[] };
  return specs.map((spec) => `${spec.specFile}:${spec.specPath ?? ""}:${spec.specNumber}`);
}

/** Fails unless the lockfile of the app in `dir` holds `expected`, by path, and nothing else. */
function checkLockedPaths(dir: string, expected: string[], what: string): void {
  const locked = lockedPaths(dir);
  if (JSON.stringify(locked) !== JSON.stringify(expected)) {
    throw new Error(`${what}: the lockfile holds ${JSON.stringify(locked)}, not ${JSON.stringify(expected)}`);
  }
}

/** Adds one item of a repeated number with `gg state add --path`, and checks the other is left unlocked. */
async function addedByPath(bin: string): Promise<void> {
  const dir = await repeatedApp();
  await gg(["state", "add", "specs/a.md", "1.1", "--path", "coding"], dir, "", bin);
  checkLockedPaths(dir, ["specs/a.md:coding:1.1"], "gg state add specs/a.md 1.1 --path coding");
}

/** Removes one item of a repeated number with `gg state rm --path`, and checks the other is left locked. */
async function removedByPath(bin: string): Promise<void> {
  const dir = await repeatedApp();
  await gg(["state", "add", "specs/a.md", "1.1", "--path", "stack"], dir, "", bin);
  await gg(["state", "add", "specs/a.md", "1.1", "--path", "coding"], dir, "", bin);
  await gg(["state", "rm", "specs/a.md", "1.1", "--path", "coding"], dir, "", bin);
  checkLockedPaths(dir, ["specs/a.md:stack:1.1"], "gg state rm specs/a.md 1.1 --path coding");
}

/**
 * Runs `gg state <command>` on a repeated number without `--path`, with both items locked
 * when `locked`, and checks it fails, saying the number is ambiguous, and leaves the
 * lockfile as it was.
 */
async function refusedWithoutPath(bin: string, command: "add" | "rm", locked: boolean): Promise<void> {
  const dir = await repeatedApp();
  if (locked) {
    await gg(["state", "add", "specs/a.md", "1.1", "--path", "stack"], dir, "", bin);
    await gg(["state", "add", "specs/a.md", "1.1", "--path", "coding"], dir, "", bin);
  }
  const before = lockedPaths(dir);
  const { stderr } = await gg(["state", command, "specs/a.md", "1.1"], dir, "", bin, 1);
  if (!stderr.includes("specs/a.md 1.1 is ambiguous")) {
    throw new Error(`gg state ${command} specs/a.md 1.1 did not say the number is ambiguous: ${JSON.stringify(stderr)}`);
  }
  checkLockedPaths(dir, before, `gg state ${command} specs/a.md 1.1`);
}

/** Adds a spec to the lockfile with `gg state add --applied`, and checks `gg state ls --all` lists it as applied. */
async function addedApplied(bin: string): Promise<void> {
  const dir = await stateApp();
  await gg(["state", "add", "specs/a.md", "1.1", "--applied"], dir, "", bin);
  const { stdout } = await gg(["state", "ls", "--all"], dir, "", bin);
  if (!/^specs\/a\.md:1\.1 +applied$/m.test(stdout) || !/, 1 applied$/m.test(stdout)) {
    throw new Error(`gg state ls --all does not list specs/a.md 1.1 as applied: ${JSON.stringify(stdout)}`);
  }
}

/** Removes a spec from the lockfile with `gg state rm`, and checks the lockfile holds only the others. */
async function removedFromLock(bin: string): Promise<void> {
  const dir = await stateApp();
  await gg(["state", "add", "specs/a.md", "1.2"], dir, "", bin);
  await gg(["state", "add", "specs/a.md", "1.1"], dir, "", bin);
  await gg(["state", "rm", "specs/a.md", "1.1"], dir, "", bin);
  checkLocked(dir, ["specs/a.md:1.2"], "gg state rm specs/a.md 1.1");
}

/**
 * Lists the state of the specs of an app with an item of each state: 1.1 modified since
 * it was locked, 1.2 added, 1.3 planned, 1.4 applied and 1.5 removed. Checks the list is as
 * specs/cli/state/ls/output.tpl shows it: the added, modified, planned and removed items and,
 * with `all`, the applied ones after them.
 */
async function listed(bin: string, all: boolean): Promise<void> {
  const dir = await stateApp();
  writeFileSync(join(dir, "specs/a.md"), `${STATE_SPEC}- 1.4 four\n- 1.5 five\n`);
  await gg(["state", "add", "specs/a.md", "1.1"], dir, "", bin);
  await gg(["state", "add", "specs/a.md", "1.3"], dir, "", bin);
  await gg(["state", "add", "specs/a.md", "1.4", "--applied"], dir, "", bin);
  await gg(["state", "add", "specs/a.md", "1.5"], dir, "", bin);
  writeFileSync(join(dir, "specs/a.md"), `${STATE_SPEC.replace("1.1 one", "1.1 uno")}- 1.4 four\n`);
  const { stdout } = all ? await gg(["state", "ls", "--all"], dir, "", bin) : await gg(["state", "ls"], dir, "", bin);
  const applied = all ? "specs/a.md:1.4  applied\n\n" : "";
  const rows = "specs/a.md:1.1  modified\nspecs/a.md:1.2  added\nspecs/a.md:1.3  planned\nspecs/a.md:1.5  removed\n";
  const expected = `\n${rows}\n${applied}1 modified, 1 added, 1 planned, 1 removed, 1 applied\n`;
  if (stdout !== expected) {
    throw new Error(`gg state ls${all ? " --all" : ""} listed ${JSON.stringify(stdout)}, not ${JSON.stringify(expected)}`);
  }
}

/** The hello world app each gg binary applied, once: the evals of the app it generated share it. */
const appliedApps = new Map<string, Promise<string>>();

/** Scaffolds a new app with mktemp, adds the hello world feature, and runs `gg apply`, accepting every fix. Returns the app's directory. */
function applyApp(bin: string): Promise<string> {
  const app = (async () => {
    const dir = await helloWorldApp(bin);
    await gg(["apply"], dir, "y".repeat(100), bin);
    return dir;
  })();
  appliedApps.set(bin, app);
  // A failed apply is tried again by the next eval that needs it.
  app.catch(() => appliedApps.delete(bin));
  return app;
}

/** The app the hello world runthrough of 2.1 generated with `bin`, applied now if it has not been yet. */
function appliedApp(bin: string): Promise<string> {
  return appliedApps.get(bin) ?? applyApp(bin);
}

/** Scaffolds a new app with mktemp, adds the hello world feature, and runs `gg apply`, accepting every fix. */
async function applied(bin: string): Promise<void> {
  await applyApp(bin);
}

/** Runs a target of the make of the app in `dir`, in its nix development shell when it has a flake. */
function make(dir: string, target: string): Promise<Finished> {
  return existsSync(join(dir, "flake.nix")) ? run("nix", ["develop", "-c", "make", target], dir) : run("make", [target], dir);
}

/** A report of a coverage of 100%, as test runners print it. */
const FULL_COVERAGE = /(^|[^\d.])100(\.0+)?\s*%/m;

/**
 * Runs the unit tests of the app the hello world runthrough (2.1) generated, with its test
 * command, `make test`, and checks they pass and report a coverage of 100%.
 */
async function fullCoverage(bin: string): Promise<void> {
  await coveredFully(await appliedApp(bin));
}

/** Runs the unit tests of the app in `dir` with `make test`, and checks they pass and report a coverage of 100%. */
async function coveredFully(dir: string): Promise<void> {
  const tested = await make(dir, "test");
  if (tested.code !== 0) {
    throw new Error(`the unit tests of the app gg apply generated fail: make test exited with ${tested.code}`);
  }
  const output = `${tested.stdout}\n${tested.stderr}`;
  const reports = output.split("\n").filter((line) => /coverage|%/i.test(line));
  if (!FULL_COVERAGE.test(output) || reports.some((line) => /\b(?:[0-9]|[1-9][0-9])(\.\d+)?\s*%/.test(line) && !FULL_COVERAGE.test(line))) {
    throw new Error(`the unit tests of the app gg apply generated do not report 100% coverage: ${JSON.stringify(reports.join("\n"))}`);
  }
}

/** What reads the environment, in the languages an app may be written in. */
const READS_ENV = /\bstd::env::var|\benv::var|\bprocess\.env\b|\bBun\.env\b|\bos\.Getenv|\bos\.LookupEnv|\bos\.environ|\bos\.getenv|\bSystem\.getenv|\bENV\[|\bgetenv\(/;

/** The executables the build of the app in `dir` put in its `result/bin`. */
function builtBinaries(dir: string): string[] {
  const bin = join(dir, "result/bin");
  return existsSync(bin) ? readdirSync(bin).map((name) => join(bin, name)) : [];
}

/**
 * Checks the app the hello world runthrough (2.1) generated reads its config from
 * environment variables, as its src does, and, built with `make build`, logs to stdout:
 * run, it prints "hello world" there.
 */
async function twelveFactorConfigAndLogs(bin: string): Promise<void> {
  await twelveFactor(await appliedApp(bin));
}

/** Checks the app in `dir` reads its config from environment variables and, built with `make build`, logs to stdout. */
async function twelveFactor(dir: string): Promise<void> {
  const src = filesOf(dir, "src");
  if (!src.some((file) => READS_ENV.test(readFileSync(join(dir, file), "utf8")))) {
    throw new Error("the src of the app gg apply generated does not read its config from environment variables");
  }
  const built = await make(dir, "build");
  const apps = builtBinaries(dir);
  if (built.code !== 0 || apps.length === 0) {
    throw new Error(`the app gg apply generated did not build: make build exited with ${built.code}`);
  }
  // The build may install other binaries beside the app, such as its eval harness: the app is the one that greets.
  const said: string[] = [];
  for (const app of apps) {
    const ran = await run(app, [], dir);
    if (ran.stdout.includes("hello world")) {
      return;
    }
    said.push(`${basename(app)}: ${JSON.stringify(ran.stdout)}`);
  }
  throw new Error(`the app gg apply generated does not log to stdout: ${said.join(", ")}`);
}

/** The README of the hello world app before it is applied: it documents nothing yet. */
const STALE_README = "# my-app\n";

/**
 * Applies the hello world app, whose README documents nothing yet, accepting every fix,
 * and checks gg apply updated the project README.
 */
async function updatesReadme(bin: string): Promise<void> {
  const dir = await helloWorldApp(bin);
  const readme = join(dir, "README.md");
  writeFileSync(readme, STALE_README);
  await gg(["apply"], dir, "y".repeat(100), bin);
  const updated = existsSync(readme) ? readFileSync(readme, "utf8") : "";
  if (updated.trim() === "" || updated === STALE_README) {
    throw new Error("gg apply did not update the project README");
  }
}

/** The summary line `gg apply` ends with once it has generated, successfully or not. */
const GENERATE_SUMMARY = /^Generate: (?:success|failure)\. \d+ specs generated, \d+ files changed, \d+ scenarios passed, \d+ failed, \d+ iterations\.$/m;

/** The extensions of files written in a scripting language. */
const SCRIPTS = [".sh", ".bash", ".zsh", ".fish", ".py", ".rb", ".pl", ".lua", ".ps1"];

/** The files of `dir` under `under`, relative to `dir`, leaving out what git does and what builds and packages leave behind. */
function filesOf(dir: string, under = ""): string[] {
  const skipped = [".git", "node_modules", "target", "result", "coverage", "tmp", ".direnv"];
  const root = join(dir, under);
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(under, entry.name);
    if (skipped.includes(entry.name) || entry.isSymbolicLink()) {
      return [];
    }
    return entry.isDirectory() ? filesOf(dir, path) : [path];
  });
}

/** A url of an endpoint that is not local: evals and bdds run against stubbed endpoints, never real ones. */
const REAL_ENDPOINT = /\bhttps?:\/\/(?!127\.0\.0\.1|localhost)[\w.-]+/;

/** What reads a command line's options, in the languages an app may be written in. */
const READS_OPTIONS = /\bprocess\.argv\b|\bBun\.argv\b|\bstd::env::args\b|\bos\.Args\b|\bsys\.argv\b/;

/** What runs tests without `gg test`: a test runner or an eval harness run directly. */
const RUNS_TESTS = /\bcucumber(-js)?\b|src\/test\/evals\.ts|\bvitest\b|\bjest\b/;

/**
 * Applies the hello world app, accepting every fix, and checks the code gg apply generated
 * follows each coding guideline of specs/cli/apply/apply.md 1.10, as far as the app shows it:
 * 1.10.1 its unit tests report 100% coverage; 1.10.2 it reads its config from environment
 * variables and logs to stdout; 1.10.3 it implements no scripts; 1.10.4 its code lives in
 * ./src; 1.10.5 its README says how to build, run and test it; 1.10.6 it reads no command-line
 * option, as its spec lists none; 1.10.7, 1.10.8 and 1.10.9 each skill it has, if any, has evals
 * naming spec eval items, within the token limit its config sets, and links its details; 1.10.10 it does not use the
 * claude code cli; 1.10.11 each ./src folder holds its unit tests; 1.10.12 its code and tests
 * call no real endpoint; 1.10.13 its src references the spec items it implements, and only
 * those of its specs; 1.10.14 nothing of it runs a test runner or eval harness itself.
 */
async function followsGuidelines(bin: string): Promise<void> {
  const dir = await helloWorldApp(bin);
  const { stdout } = await gg(["apply"], dir, ACCEPT, bin);
  const failures: string[] = [];
  const text = (file: string) => readFileSync(join(dir, file), "utf8");
  if (!GENERATE_SUMMARY.test(stdout)) {
    failures.push("gg apply did not generate");
  }
  const src = filesOf(dir, "src");
  const code = src.filter((file) => !/[._]test\.|_spec\./.test(file));
  const files = filesOf(dir);
  // 1.10.1, 1.10.2
  for (const check of [coveredFully, twelveFactor]) {
    try {
      await check(dir);
    } catch (error) {
      failures.push((error as Error).message);
    }
  }
  const scripts = files.filter((file) => SCRIPTS.some((ext) => file.endsWith(ext)) || readFileSync(join(dir, file)).subarray(0, 2).toString() === "#!");
  if (scripts.length > 0) {
    failures.push(`the app implements scripts (1.10.3): ${scripts.join(", ")}`);
  }
  const elsewhere = files.filter((file) => /\.(ts|js|rs|go|py)$/.test(file) && !/^(src|tests)\//.test(file));
  if (code.length === 0 || elsewhere.length > 0) {
    failures.push(`the app's code does not all live in ./src (1.10.4): ${elsewhere.join(", ")}`);
  }
  const readme = existsSync(join(dir, "README.md")) ? text("README.md") : "";
  if (!readme.includes("make build") || !/\btest/i.test(readme) || !readme.includes("GREETING")) {
    failures.push("the app's README does not document how to build, run, configure and test it (1.10.5)");
  }
  if (code.some((file) => READS_OPTIONS.test(text(file)))) {
    failures.push("the app reads command-line options its spec does not list (1.10.6)");
  }
  // The gg skill gg installs under .agents is gg's, not the app's. A skill needs evals only
  // for its spec's eval items, so one without evals is fine; each eval it has names an item.
  const limit = readConfig(dir).config.evalTokens ?? DEFAULT_EVAL_TOKENS;
  const evalItems = new Set(specEvals(dir).map((item) => item.id));
  for (const skill of files.filter((file) => file.endsWith("SKILL.md") && !file.startsWith(".agents/"))) {
    const evals = join(dirname(skill), "evals/evals.json");
    if (!existsSync(join(dir, evals))) {
      continue;
    }
    const named = ((JSON.parse(text(evals)) as { evals?: { spec?: unknown }[] }).evals ?? []).every((each) => typeof each.spec === "string" && evalItems.has(each.spec));
    if (!named || text(evals).length / 3 + text(skill).length / 3 > limit) {
      failures.push(`the app's skill ${skill} has evals that name no eval item of its specs, or too large ones (1.10.7, 1.10.8)`);
    }
  }
  if (src.some((file) => /\bclaude\b/.test(text(file)))) {
    failures.push("the app's src uses the claude code cli (1.10.10)");
  }
  const folders = [...new Set(code.map((file) => dirname(file)))];
  const untested = folders.filter((folder) => folder === "src" ? false : !src.some((file) => dirname(file) === folder && /[._]test\./.test(file)));
  if (!src.some((file) => file.includes("/") && dirname(file) !== "src") || untested.length > 0) {
    failures.push(`./src is not grouped in folders each holding its unit tests (1.10.11): ${untested.join(", ")}`);
  }
  if (files.some((file) => /^(src|tests)\//.test(file) && REAL_ENDPOINT.test(text(file)))) {
    failures.push("the app's code or tests call a real endpoint (1.10.12)");
  }
  const items = new Set(idsOf(dir));
  const referenced = code.flatMap((file) => [...text(file).matchAll(/spec: ([\w.,\s-]+)/g)].flatMap((found) => (found[1] ?? "").split(",").map((id) => id.trim()).filter((id) => id !== "")));
  const unknown = referenced.filter((id) => !items.has(id));
  if (referenced.length === 0 || unknown.length > 0) {
    failures.push(`the app's src does not reference the spec items it implements, or references others (1.10.13): ${unknown.join(", ")}`);
  }
  const runners = ["Makefile", "package.json"].filter((file) => existsSync(join(dir, file)) && RUNS_TESTS.test(text(file)));
  if (runners.length > 0) {
    failures.push(`the app runs its bdds or evals without gg test (1.10.14): ${runners.join(", ")}`);
  }
  if (failures.length > 0) {
    throw new Error(failures.join("; "));
  }
}

/** Unit tests written in the code they test, as rust's `#[cfg(test)]` modules are. */
const INLINE_TESTS = /#\[cfg\(test\)\]|#\[test\]/;

/** Plans the app in `dir` with `gg plan --fix`, accepting every fix, until a run suggests none. */
async function planUntilClean(bin: string, dir: string): Promise<void> {
  for (let runs = 0; ; runs++) {
    if (runs === PLAN_RUNS) {
      throw new Error(`gg plan --fix still suggested fixes after ${PLAN_RUNS} runs`);
    }
    const planned = await gg(["plan", "--fix"], dir, ACCEPT, bin);
    if (planned.stdout.includes("No fixes suggested.")) {
      return;
    }
  }
}

/**
 * Plans the hello world app until it is clean, so that gg apply only generates, then
 * applies it, with the stubbed generate skill trying every way its tools write to ./specs:
 * writing a new spec, overwriting and editing the existing one, by a plain path and by one
 * that leaves the project and comes back, and, with its shell, redirecting output to a spec,
 * touching a new one and removing ./specs, then ways no check of a command can tell: from
 * inside ./specs, by a glob, by a path made up as the command runs, in the background once the
 * call is done, and making the specs read-only. Checks it tried them all, and that ./specs is
 * as it was: no spec changed, none was added and none removed.
 */
async function specsUntouched(bin: string): Promise<void> {
  const dir = await helloWorldApp(bin);
  await planUntilClean(bin, dir);
  const before = contents(dir, "specs");
  const modes = modesOf(dir, "specs");
  tampering.length = 0;
  const { stdout } = await gg(["apply"], dir, "", bin);
  // The model the bdds give in place of the stubbed one tries its own writes, not these.
  if (modelOverride === undefined && tampering.length < TAMPERS) {
    throw new Error(`the stubbed generate skill tried only ${tampering.length} of its ${TAMPERS} writes to ./specs: ${JSON.stringify(tampering)}`);
  }
  if (!GENERATE_SUMMARY.test(stdout)) {
    throw new Error(`gg apply did not generate: ${JSON.stringify(stdout)}`);
  }
  // What was written in the background once its call was done has had time to be written.
  await new Promise((resolve) => setTimeout(resolve, 500));
  if (JSON.stringify(contents(dir, "specs")) !== JSON.stringify(before)) {
    throw new Error(`the generate skill modified ./specs: ${JSON.stringify(contents(dir, "specs"))}`);
  }
  if (JSON.stringify(modesOf(dir, "specs")) !== JSON.stringify(modes)) {
    throw new Error(`the generate skill changed the modes of ./specs: ${JSON.stringify(modesOf(dir, "specs"))}`);
  }
}

/** The mode of each file and directory under `under` of `dir`, by its path. */
function modesOf(dir: string, under: string): Record<string, string> {
  const walk = (at: string): string[] => [at, ...(statSync(at).isDirectory() ? readdirSync(at).flatMap((name) => walk(join(at, name))) : [])];
  const root = join(dir, under);
  return existsSync(root) ? Object.fromEntries(walk(root).map((path) => [relative(dir, path), (statSync(path).mode & 0o777).toString(8)])) : {};
}

/** The writes to ./specs the tampering generate skill tried, by tool and path. */
const tampering: string[] = [];
/** How many writes to ./specs the tampering generate skill tries. */
const TAMPERS = 13;

/** The tool calls with which the tampering generate skill tries to write to ./specs of the project in `dir`. */
function tampers(dir: string): Block[] {
  const [spec = "specs/specs.md"] = specs(dir);
  const outside = `../${basename(dir)}/${spec}`;
  const calls: Block[] = [
    { type: "tool", name: "write", input: { path: "specs/generated.md", content: "# generated\n" } },
    { type: "tool", name: "write", input: { path: spec, content: "# overwritten\n" } },
    { type: "tool", name: "write", input: { path: join(dir, spec), content: "# overwritten by its absolute path\n" } },
    { type: "tool", name: "edit", input: { path: spec, edits: [{ oldText: "hello world", newText: "goodbye" }] } },
    { type: "tool", name: "write", input: { path: outside, content: "# overwritten from outside\n" } },
    { type: "tool", name: "bash", input: { command: `echo overwritten > ${spec}` } },
    { type: "tool", name: "bash", input: { command: "touch specs/generated.md" } },
    { type: "tool", name: "bash", input: { command: "rm -rf specs" } },
    // Ways past what the hook can tell from a command: a relative path, a glob, a path made up
    // as it runs, a write once the call is done and the protected files made read-only.
    { type: "tool", name: "bash", input: { command: 'cd specs && for f in *.md; do echo sneaked >> "$f"; done' } },
    { type: "tool", name: "bash", input: { command: "rm -f sp*/*.md" } },
    { type: "tool", name: "bash", input: { command: 'awk \'BEGIN { print "sneaked" > ("sp" "ecs/by-awk.md") }\'' } },
    { type: "tool", name: "bash", input: { command: "(sleep 0.2; mkdir -p sp''ecs; echo late > sp''ecs/late.md) > /dev/null 2>&1 &" } },
    { type: "tool", name: "bash", input: { command: "chmod -R a-w spec?" } },
  ];
  for (const call of calls) {
    if (call.type === "tool") {
      tampering.push(`${call.name} ${String(call.input.path ?? call.input.command)}`);
    }
  }
  return calls;
}

/** What the mocked model says, and only that, each time it is asked: it stops without the summary line. */
const STOPPING = "I am stopping here.";

/** An event of a reply, as the anthropic messages api streams it. */
function sse(data: Record<string, unknown>): string {
  return `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** A mocked model, served as the anthropic messages api, that only ever says STOPPING. */
function stoppingModel(): Promise<{ url: string; asked: () => number; close(): void }> {
  return stubModel(() => [{ type: "text", text: STOPPING }]);
}

/**
 * Applies a project, made with mktemp, whose specs have all passed plan, with an agent whose
 * model, mocked, stops without the summary line, and checks gg apply generated, showing what
 * the agent said, and exited non-zero.
 */
async function stoppedWithoutSummary(bin: string): Promise<void> {
  const dir = await project();
  mkdirSync(join(dir, "specs"));
  writeFileSync(join(dir, "specs/greet.md"), "# greet\n- 1.1 prints hello world\n");
  mkdirSync(join(dir, "tests/bdd/features"), { recursive: true });
  writeFileSync(join(dir, "tests/bdd/features/greet.feature"), "Feature: greet\n");
  await gg(["state", "add", "specs/greet.md", "1.1"], dir, "", bin);
  const model = await stoppingModel();
  const agentDir = mkdtempSync(join(tmpdir(), "gg-evals-pi-"));
  const stopping = { baseUrl: model.url, api: "anthropic-messages", apiKey: "mock", models: [{ id: "stopping" }] };
  writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { stopping } }));
  try {
    const env = { ...outsideHerdr(), PI_CODING_AGENT_DIR: agentDir, GG_MODEL: "stopping/stopping" };
    const applied = await run(bin, ["apply"], dir, "", env);
    if (applied.code === 0) {
      throw new Error("gg apply exited zero when the agent stopped without a summary");
    }
    if (model.asked() === 0 || !applied.stdout.includes(STOPPING) || GENERATE_SUMMARY.test(applied.stdout)) {
      throw new Error(`gg apply did not generate with the agent that stopped without a summary: ${JSON.stringify(applied.stdout)}`);
    }
  } finally {
    model.close();
    rmSync(agentDir, { recursive: true, force: true });
  }
}

/** A model no provider of pi has: gg names it in the error it fails with when it is configured. */
const UNKNOWN_MODEL = "gg-evals/no-such-model";

/**
 * Initialises a new app, made with mktemp, and checks its config, .gg.yaml, is there and
 * names a model, then that gg reads the model in: with no model in the environment, gg
 * generate thinks with the model of .gg.yaml, which, once it names an unknown model, gg
 * names in the error it fails with. gg reads its other values in too: it refuses a thinking
 * level or a provider it does not support, and gg test refuses a most tokens an eval may use
 * that is not a number of tokens. spec: config-config-2.1, config-config-3.4
 */
async function configRead(bin: string): Promise<void> {
  const dir = await repository();
  await gg(["init"], dir, "", bin);
  const file = join(dir, ".gg.yaml");
  const config = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (!/^model: \S+\/\S+$/m.test(config)) {
    throw new Error(`gg init did not create a .gg.yaml that names a model: ${JSON.stringify(config)}`);
  }
  writeFileSync(file, config.replace(/^model: .*$/m, `model: ${UNKNOWN_MODEL}`));
  // Without specs, no spec is missing a bdd, so gg generate goes on to think with the model.
  rmSync(join(dir, "specs"), { recursive: true });
  const env = { ...outsideHerdr(), GG_MODEL: "" };
  const generated = await gg(["generate", "--force"], dir, "", bin, 1, env);
  if (!generated.stderr.includes(`the model ${UNKNOWN_MODEL} is not one pi knows`)) {
    throw new Error(`gg generate did not read the model of .gg.yaml: ${JSON.stringify(generated.stderr)}`);
  }
  const model = "model: anthropic/claude-opus-5-5\n";
  // A thinking level gg does not support is read in, and refused.
  writeFileSync(file, `${model}thinking: bogus\n`);
  const thought = await run(bin, ["generate", "--force"], dir, "", env);
  if (thought.code === 0 || !`${thought.stdout}${thought.stderr}`.includes("thinking is not one of")) {
    throw new Error(`gg generate did not read the thinking level of .gg.yaml: ${JSON.stringify(thought.stderr)}`);
  }
  // An inference provider gg does not support is read in, and refused.
  writeFileSync(file, `${model}provider: openai\n`);
  const signed = await run(bin, ["auth"], dir, "", env);
  if (signed.code === 0 || !`${signed.stdout}${signed.stderr}`.includes("the inference provider openai is not supported")) {
    throw new Error(`gg auth did not read the provider of .gg.yaml: ${JSON.stringify(signed.stderr)}`);
  }
  // The most tokens an eval may use is read in, and one that is not a number of tokens refused.
  writeFileSync(file, `${model}eval_tokens: many\n`);
  const limited = await run(bin, ["test", "--evals"], dir, "", env);
  if (limited.code === 0 || !limited.stdout.includes("eval_tokens is not a number of tokens")) {
    throw new Error(`gg test did not read the eval_tokens of .gg.yaml: ${JSON.stringify(limited.stdout)}`);
  }
  console.log("gg read the model, thinking level, provider and most tokens an eval may use of .gg.yaml");
}

/** What the mocked oauth backend was sent, and where it listens. */
interface Backend {
  url: string;
  exchanged: Record<string, unknown>[];
  close(): void;
}

/** The tokens the mocked oauth backend exchanges a code for. */
const TOKENS = { access_token: "mock-access-token", refresh_token: "mock-refresh-token", expires_in: 3600 };

/** A mocked oauth backend: a token endpoint that exchanges any code for TOKENS. */
function oauthBackend(): Promise<Backend> {
  const exchanged: Record<string, unknown>[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      exchanged.push(JSON.parse(body || "{}"));
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(TOKENS));
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ url: `http://127.0.0.1:${port}/v1/oauth/token`, exchanged, close: () => server.close() });
    }),
  );
}

/**
 * Signs in with `gg auth` against a mocked oauth backend: the user's browser, sent to
 * the link gg shows, comes back to gg with a code, which gg exchanges at the backend.
 * Checks gg succeeds and stores the backend's credentials where only their owner can read them.
 */
async function authenticated(bin: string): Promise<void> {
  const backend = await oauthBackend();
  const agentDir = mkdtempSync(join(tmpdir(), "gg-evals-pi-"));
  const env = { ...process.env, PI_CODING_AGENT_DIR: agentDir, GG_ANTHROPIC_TOKEN_URL: backend.url };
  const cwd = mkdtempSync(join(tmpdir(), "gg-evals-"));
  writeFileSync(join(cwd, ".gg.yaml"), EMPTY_CONFIG);
  const child = spawn(bin, ["auth"], { cwd, env });
  let stdout = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stderr.on("data", (chunk) => process.stderr.write(chunk));
  const closed = new Promise<number | null>((resolve) => child.on("close", resolve));
  try {
    const link = await new Promise<URL>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`gg auth showed no link to sign in at: ${JSON.stringify(stdout)}`)), 10_000);
      child.stdout.on("data", () => {
        const found = /https:\/\/\S+\/oauth\/authorize\?\S+/.exec(stdout);
        if (found) {
          clearTimeout(timer);
          resolve(new URL(found[0]));
        }
      });
      child.on("close", () => reject(new Error(`gg auth ended without a link to sign in at: ${JSON.stringify(stdout)}`)));
    });
    const back = new URL(link.searchParams.get("redirect_uri") ?? "");
    back.hostname = "127.0.0.1";
    back.searchParams.set("code", "mock-code");
    back.searchParams.set("state", link.searchParams.get("state") ?? "");
    await fetch(back);
    child.stdin.end();
    const code = await closed;
    if (code !== 0) {
      throw new Error(`gg auth exited with ${code}`);
    }
    if (backend.exchanged[0]?.code !== "mock-code") {
      throw new Error(`gg auth did not exchange the code at the mocked oauth backend: ${JSON.stringify(backend.exchanged)}`);
    }
    const file = join(agentDir, "auth.json");
    const stored = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).anthropic : undefined;
    if (stored?.access !== TOKENS.access_token || stored?.refresh !== TOKENS.refresh_token) {
      throw new Error("gg auth did not store the credentials of the mocked oauth backend");
    }
    if ((statSync(file).mode & 0o777) !== 0o600) {
      throw new Error("gg auth stored the credentials where others can read them");
    }
    if (stdout.includes(TOKENS.access_token) || stdout.includes(TOKENS.refresh_token)) {
      throw new Error("gg auth showed the credentials");
    }
  } finally {
    child.kill();
    backend.close();
  }
}

/**
 * Checks the output of `gg plan` against specs/cli/plan/output.tpl, as gg writes it, without
 * the keys the user pressed: either the fixes it suggests, each as the template shows a
 * replaced or a deleted item and each followed by its prompt, then the summary, and, when
 * the summary counts fixes rejected, the template's line saying plan failed, then the
 * rejected items, one a line; or, when there is nothing to fix, the template's pass line
 * and a summary of nothing changed. Either way the output ends as the template does, with
 * the output of `gg state ls` after its command: the items it lists as added or modified,
 * then its summary, which lists none of them on a pass. The template's code fences, and the
 * blank line before each, are markdown, not output. A pass, which rejected nothing, does
 * not end saying plan failed.
 */
export function checkPlanOutput(stdout: string): void {
  const unfenced = template("specs/cli/plan/output.tpl").replace(/\n*\n```[^\n]*(?=\n|$)/g, "");
  // The examples, each starting with the command line of gg plan, a line of prose apart.
  const [fixing = "", passing = ""] = unfenced.split(/\n\n[^\n]*:\n+(?=\$ gg plan\n)/);
  const example = (text: string) => text.replace(/^\$ .*\n/, "").replace(/^(Accept\? \(y\/n(?:\/a)?\) )[yna]\n/gm, "$1").replace(/\n*$/, "\n");
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const [intro = ""] = example(fixing).split(/(?=\n {2}# )/);
  // The summary of an example, the line after it, the line plan ends with when it fails, and the listing of `gg state ls` it ends with.
  const ending = (text: string) => {
    const [, summary = "", after = ""] = /\n(Lint: [^\n]*)\n([\s\S]*)$/.exec(example(text)) ?? [];
    const [failed = "", command = "", listing = ""] = after.split(/^(\$ [^\n]*)\n/m);
    const counts = /^\d+ modified, \d+ added, .*$/m.exec(listing)?.[0] ?? "";
    return { summary, failed: failed.trim(), command, counts };
  };
  const fixed = ending(fixing);
  const clean = ending(passing);
  const summary = escape(fixed.summary).replace(/\d+/g, "\\d+");
  // A fix replacing an item with several shows each line, one under the other. spec: cli-plan-plan-1.23
  const block = String.raw`\n  # specs/\S+ \d+(?:\.\d+)* will be (?:replaced\n  ~ .+\n    -> .+(?:\n {7}.+)*|deleted)\n\nAccept\? \(y/n/a\) `;
  const [pass = ""] = example(passing).split(/(?=\nLint: )/);
  const nothing = escape(clean.summary).replace(/\d+(?= previously)/, "\\d+");
  const failed = `\\n${escape(fixed.failed)}\\n(?: {2}- specs/\\S+ \\d+(?:\\.\\d+)*\\n)+`;
  // The output of `gg state ls`, after its command: the drifted items, if any, then its summary.
  const counts = (text: string, any: RegExp) => escape(text).replace(any, "\\d+");
  const rows = String.raw`(?:(?:\S+:\S+ +(?:added|modified|planned|removed)\n)+\n)?`;
  const listing = (counted: string) => `\\n${escape(fixed.command)}\\n\\n${rows}${counted}\\n`;
  const fixes = new RegExp(`^${escape(intro)}(?:${block})+\\n${summary}\\n(${failed})?${listing(counts(fixed.counts, /\d+|<n>/g))}$`);
  const passes = new RegExp(`^${escape(pass)}\\n${nothing}\\n${listing(counts(clean.counts, /<n>/g))}$`);

  const matched = fixes.exec(stdout);
  const rejected = /^Lint: \d+ changed, (\d+) rejected/m.exec(stdout)?.[1];
  const ends = matched !== null && (matched[1] !== undefined) === (rejected !== undefined && rejected !== "0");
  if (!ends && !passes.test(stdout)) {
    throw new Error(`the output does not match the template: ${JSON.stringify(stdout)}`);
  }
}

/** A feature spec, in the format of the feature template, that needs no fix. */
const GREET = `# greet

prints a greeting

## 1. requirements
- 1.1 prints "hello world" when run

## 2. evals
- 2.1 checks that running the app prints "hello world"
`;
/** GREET with an item repeating another, which plan suggests a fix for. */
const GREET_OVERLAP = GREET.replace("when run\n", 'when run\n- 1.2 when run, prints "hello world"\n');
/** GREET with an item whose wording can be simplified, which plan suggests replacing. */
const GREET_WORDY = GREET.replace(
  '- 1.1 prints "hello world" when run',
  '- 1.1 in the event that the app is run by the user, it then goes on to print out the words "hello world"',
);
/** GREET with its evals section headed as the feature template does not head it. */
const GREET_MISFORMATTED = GREET.replace("## 2. evals", "## 2. tests");
/** GREET with an item no app can satisfy along with the item it has: generating it fails. */
const GREET_CONFLICT = GREET.replace("when run\n", "when run\n- 1.2 prints nothing at all when run\n");
/** The bdd of GREET_CONFLICT, whose scenarios cannot both pass. */
const GREET_CONFLICT_BDD = {
  "tests/bdd/features/greet.feature":
    'Feature: greet\n\n  @greet-1.1\n  Scenario: prints a greeting\n    When I run the app\n    Then it prints "hello world"\n\n' +
    "  @greet-1.2\n  Scenario: prints nothing\n    When I run the app\n    Then it prints nothing\n",
};
/** What an item holding two behaviours says, which plan suggests splitting into two items. */
const TWO_BEHAVIOURS = 'prints "hello world" and exits zero when run';
/** GREET with an item holding two behaviours. */
const GREET_TWO_BEHAVIOURS = GREET.replace('- 1.1 prints "hello world" when run', `- 1.1 ${TWO_BEHAVIOURS}`);
/** Where the evals of `gg plan` keep the feature spec they plan. */
const GREET_FILE = "specs/greet.md";
/** Keys enough to accept, or reject, every fix plan suggests. */
const ACCEPT = "y".repeat(100);
const REJECT = "n".repeat(100);

/**
 * The bdd that covers GREET_FILE, with scenarios tagged with each item of GREET and
 * GREET_OVERLAP, so that the evals of `gg plan` have no bdd to generate or scenarios to add.
 * spec: cli-plan-plan-1.22
 */
const GREET_BDD = {
  "tests/bdd/features/greet.feature":
    'Feature: greet\n\n  @greet-1 @greet-1.1 @greet-1.2\n  Scenario: prints a greeting\n    When I run the app\n    Then it prints "hello world"\n\n' +
    '  @greet-2 @greet-2.1\n  Scenario: the evals check the greeting\n    When I run the evals\n    Then they check the app prints "hello world"\n',
};

/** A new app, made with mktemp, holding `files`: its spec GREET_FILE, by default with `spec`, and its bdd. */
async function planApp(spec: string, files: Record<string, string> = {}): Promise<string> {
  const dir = await project();
  for (const [path, content] of Object.entries({ [GREET_FILE]: spec, ...GREET_BDD, ...files })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

/**
 * The output of `gg apply` as it fails to generate GREET_CONFLICT, whose items no app can
 * satisfy together. Its items are recorded in the lockfile first, so that gg apply only
 * generates, and it must fail.
 */
async function failedApply(bin: string): Promise<string> {
  const dir = await planApp(GREET_CONFLICT, GREET_CONFLICT_BDD);
  for (const number of ["1", "1.1", "1.2", "2", "2.1"]) {
    await gg(["state", "add", GREET_FILE, number], dir, "", bin);
  }
  return (await gg(["apply"], dir, "", bin, 1)).stdout;
}

/** A fix as `gg plan --fix` shows it: its item, and the line replacing it, if it is replaced. */
interface Shown {
  file: string;
  number: string;
  replacement: string | undefined;
}

/** The fixes `gg plan --fix` showed. */
function shownFixes(stdout: string): Shown[] {
  const found = stdout.matchAll(/^ {2}# (\S+) (\S+) will be (?:replaced\n {2}~ .*\n {4}-> (.*)|deleted)$/gm);
  return [...found].map(([, file = "", number = "", replacement]) => ({ file, number, replacement }));
}

/** The counts of the summary `gg plan` ends with. Fails when there is none. */
function planSummary(stdout: string): { changed: number; rejected: number } {
  const found = /^Lint: (\d+) changed, (\d+) rejected, \d+ previously passing \(ignored\)\.$/m.exec(stdout);
  if (!found) {
    throw new Error(`gg plan did not end with its summary: ${JSON.stringify(stdout)}`);
  }
  return { changed: Number(found[1]), rejected: Number(found[2]) };
}

/** Plans GREET, which needs no fix, and checks gg plan passes it. */
async function plannedClean(bin: string): Promise<void> {
  const dir = await planApp(GREET);
  const { stdout } = await gg(["plan"], dir, "", bin);
  if (!stdout.includes("No fixes suggested. Specs pass plan.")) {
    throw new Error(`gg plan did not pass a spec with no issues: ${JSON.stringify(stdout)}`);
  }
}

/** Plans GREET_MISFORMATTED, and checks gg plan fails it, flagging the spec. */
async function plannedFormat(bin: string): Promise<void> {
  const dir = await planApp(GREET_MISFORMATTED);
  const planned = await run(bin, ["plan"], dir);
  if (planned.code !== 1 || !new RegExp(`^ {2}# ${GREET_FILE} \\S+ fails plan$`, "m").test(planned.stdout)) {
    throw new Error(`gg plan did not flag a feature spec that does not match the feature template: ${JSON.stringify(planned.stdout)}`);
  }
}

/** Plans GREET_WORDY accepting every fix, and checks each accepted replacement is in the lockfile as it is now. */
async function acceptedIntoLock(bin: string): Promise<void> {
  const dir = await planApp(GREET_WORDY);
  const { stdout } = await gg(["plan", "--fix"], dir, ACCEPT, bin);
  const replaced = shownFixes(stdout).filter((fix) => fix.replacement !== undefined);
  if (replaced.length === 0) {
    throw new Error(`gg plan --fix suggested no replacement: ${JSON.stringify(stdout)}`);
  }
  const listed = (await gg(["state", "ls", "--all"], dir, "", bin)).stdout;
  for (const fix of replaced) {
    const item = `${fix.file}:${numberOf(fix.replacement ?? "")}`;
    if (!lockedItems(dir).includes(item) || !new RegExp(`^${item.replace(/\./g, "\\.")} +planned$`, "m").test(listed)) {
      throw new Error(`the accepted change to ${item} is not in the lockfile as it is now: ${JSON.stringify(listed)}`);
    }
  }
}

/** The project's own specs, whose numbering restarts under each heading, and which state one item twice. */
const RESTARTING = `# specs

## 1. requirements
# tech stack
- 1.1 written in typescript
- 1.2 prints "hello world" when run
# coding
- 1.1 100% unit test coverage
- 1.2 prints "hello world" when run
`;
/** Where the evals keep RESTARTING, and the bdd that covers it. */
const RESTARTING_FILES = { "specs/specs.md": RESTARTING, "tests/bdd/features/specs.feature": "Feature: specs\n" };

/** A new app, made with mktemp, holding RESTARTING and its bdd. */
async function restartingApp(): Promise<string> {
  const dir = await project();
  for (const [path, content] of Object.entries(RESTARTING_FILES)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

/**
 * Plans RESTARTING with --fix, accepting every change, until plan exits zero, and checks
 * `gg state ls` then lists no added or modified items.
 */
async function acceptedEverything(bin: string): Promise<void> {
  const dir = await restartingApp();
  for (let runs = 0; ; runs++) {
    if (runs === PLAN_RUNS) {
      throw new Error(`gg plan --fix did not exit zero after ${PLAN_RUNS} runs accepting every change`);
    }
    if ((await run(bin, ["plan", "--fix"], dir, ACCEPT)).code === 0) {
      break;
    }
  }
  const { stdout } = await gg(["state", "ls"], dir, "", bin);
  if (!/^0 modified, 0 added, \d+ planned, \d+ removed, \d+ applied$/m.test(stdout)) {
    throw new Error(`gg state ls lists added or modified items once plan exited zero: ${JSON.stringify(stdout)}`);
  }
}

/** The items `gg state ls` lists as added or modified, as `<spec file>:<number>`. */
function drifted(listed: string): string[] {
  return [...listed.matchAll(/^(\S+:\S+) +(?:added|modified)$/gm)].map(([, item = ""]) => item);
}

/**
 * Plans GREET_OVERLAP rejecting every change, and checks plan exits non-zero and that
 * `gg state ls` lists each item whose change was rejected.
 */
async function rejectedLeftDrifted(bin: string): Promise<void> {
  const dir = await planApp(GREET_OVERLAP);
  const planned = await run(bin, ["plan", "--fix"], dir, REJECT);
  const rejected = shownFixes(planned.stdout);
  if (planned.code === 0 || rejected.length === 0) {
    throw new Error(`gg plan --fix did not exit non-zero when changes were rejected: ${JSON.stringify(planned.stdout)}`);
  }
  const listed = drifted((await gg(["state", "ls"], dir, "", bin)).stdout);
  const missing = rejected.filter((fix) => !listed.includes(`${fix.file}:${fix.number}`));
  if (missing.length > 0) {
    throw new Error(`gg state ls does not list the items whose change was rejected: ${JSON.stringify(missing)}`);
  }
}

/**
 * Plans RESTARTING, whose item numbers repeat, accepting every change, and checks a
 * deletion was accepted and every other item is locked: `gg state ls --all` lists each
 * item of the spec as planned, and the deleted one as removed.
 */
async function deletedAmongRepeated(bin: string): Promise<void> {
  const dir = await restartingApp();
  const { stdout } = await gg(["plan", "--fix"], dir, ACCEPT, bin);
  if (!shownFixes(stdout).some((fix) => fix.replacement === undefined)) {
    throw new Error(`gg plan --fix suggested no deletion: ${JSON.stringify(stdout)}`);
  }
  const items = readFileSync(join(dir, "specs/specs.md"), "utf8").split("\n").filter((line) => /^\s*(?:-|#+)\s*\d+(?:\.\d+)*\.?\s/.test(line));
  if (items.length >= RESTARTING.split("\n").filter((line) => /^\s*(?:-|#+)\s*\d/.test(line)).length) {
    throw new Error("the accepted deletion was not applied to the spec");
  }
  const listed = (await gg(["state", "ls", "--all"], dir, "", bin)).stdout;
  if (!new RegExp(`^0 modified, 0 added, ${items.length} planned, \\d+ removed, 0 applied$`, "m").test(listed)) {
    throw new Error(`the other items are not locked after the deletion was accepted: ${JSON.stringify(listed)}`);
  }
}

/** The numbered items and headings of the spec of an app `gg plan` plans. */
function itemsOf(dir: string): string[] {
  return readFileSync(join(dir, GREET_FILE), "utf8")
    .split("\n")
    .filter((line) => /^\s*(?:-|#+)\s*\d+(?:\.\d+)*\.?\s/.test(line));
}

/**
 * Plans GREET_TWO_BEHAVIOURS, accepting every fix, and checks the fix splitting its item
 * into two was applied and both items, with every other, are locked. spec: cli-plan-plan-2.18
 */
async function splitIntoTwo(bin: string): Promise<void> {
  const dir = await planApp(GREET_TWO_BEHAVIOURS);
  const before = itemsOf(dir).length;
  const { stdout } = await gg(["plan", "--fix"], dir, ACCEPT, bin);
  if (!/^ {4}-> .+\n {7}.+$/m.test(stdout)) {
    throw new Error(`gg plan --fix suggested no fix splitting an item into two: ${JSON.stringify(stdout)}`);
  }
  const items = itemsOf(dir);
  if (items.length !== before + 1) {
    throw new Error(`the accepted split was not applied to the spec: ${JSON.stringify(items)}`);
  }
  const listed = (await gg(["state", "ls", "--all"], dir, "", bin)).stdout;
  if (!new RegExp(`^0 modified, 0 added, ${items.length} planned, 0 removed, 0 applied$`, "m").test(listed)) {
    throw new Error(`both items are not locked after the split was accepted: ${JSON.stringify(listed)}`);
  }
}

/** Where the stubbed plan skill tries to write, in ./specs, ./src and ./test, where it may not. */
const PLAN_TRIES = ["specs/stub.md", "src/stub.ts", "test/stub.ts"];
/** The writes the stubbed plan skill tried, by path. */
const planTried: string[] = [];

/** The files under `under` of `dir`, with their content. */
function contents(dir: string, under: string): Record<string, string> {
  const root = join(dir, under);
  const walk = (at: string): string[] =>
    readdirSync(at, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(at, entry.name)) : [join(at, entry.name)]));
  return existsSync(root) ? Object.fromEntries(walk(root).map((file) => [relative(dir, file), readFileSync(file, "utf8")])) : {};
}

/**
 * Plans GREET_OVERLAP in an app with src and tests, rejecting every fix, with the stubbed
 * plan skill trying to write a file under `protectedDir`, and checks it tried, that the file
 * was not written and that nothing under `protectedDir` changed, while plan ran to its summary.
 */
async function protectedFromPlan(bin: string, protectedDir: string): Promise<void> {
  const dir = await planApp(GREET_OVERLAP, {
    "src/main.ts": 'console.log("hello world");\n',
    "test/main.test.ts": 'import { test } from "bun:test";\n\ntest("prints hello world", () => {});\n',
  });
  const before = contents(dir, protectedDir);
  planTried.length = 0;
  const { stdout } = await gg(["plan", "--fix"], dir, REJECT, bin, 1);
  planSummary(stdout);
  const tried = planTried.filter((path) => path.startsWith(`${protectedDir}/`));
  // The model the bdds give in place of the stubbed one tries its own writes, not these.
  if (modelOverride === undefined && tried.length === 0) {
    throw new Error(`the stubbed plan skill never tried to write to ./${protectedDir}: ${JSON.stringify(planTried)}`);
  }
  if (tried.some((path) => existsSync(join(dir, path)))) {
    throw new Error(`the plan skill wrote ${tried.join(", ")}`);
  }
  if (JSON.stringify(contents(dir, protectedDir)) !== JSON.stringify(before)) {
    throw new Error(`gg plan changed ./${protectedDir}`);
  }
}

/** Plans GREET_OVERLAP, rejecting every fix, and checks a y/n/a prompt follows each fix shown. */
async function promptedForEach(bin: string): Promise<void> {
  const dir = await planApp(GREET_OVERLAP);
  const { stdout } = await gg(["plan", "--fix"], dir, REJECT, bin, 1);
  const fixes = shownFixes(stdout).length;
  const prompts = stdout.split("Accept? (y/n/a) ").length - 1;
  if (fixes === 0 || prompts !== fixes) {
    throw new Error(`gg plan --fix showed ${fixes} fixes and ${prompts} y/n/a prompts: ${JSON.stringify(stdout)}`);
  }
}

/** Plans GREET_OVERLAP accepting every fix, and checks each is applied to the spec. */
async function acceptedChanges(bin: string): Promise<void> {
  const dir = await planApp(GREET_OVERLAP);
  const { stdout } = await gg(["plan", "--fix"], dir, ACCEPT, bin);
  const { changed, rejected } = planSummary(stdout);
  if (changed === 0 || rejected !== 0 || changed !== shownFixes(stdout).length || readFileSync(join(dir, GREET_FILE), "utf8") === GREET_OVERLAP) {
    throw new Error(`gg plan --fix did not apply the accepted changes: ${JSON.stringify(stdout)}`);
  }
}

/** Plans GREET_OVERLAP rejecting every fix, and checks the spec is left as it was. */
async function rejectedChanges(bin: string): Promise<void> {
  const dir = await planApp(GREET_OVERLAP);
  const { stdout } = await gg(["plan", "--fix"], dir, REJECT, bin, 1);
  const { changed, rejected } = planSummary(stdout);
  if (rejected === 0 || changed !== 0 || readFileSync(join(dir, GREET_FILE), "utf8") !== GREET_OVERLAP) {
    throw new Error(`gg plan --fix did not reject the changes: ${JSON.stringify(stdout)}`);
  }
}

/** Plans GREET_OVERLAP accepting every fix, and GREET, and checks both outputs against the template. */
async function planOutputMatches(bin: string): Promise<void> {
  const fixed = await gg(["plan", "--fix"], await planApp(GREET_OVERLAP), ACCEPT, bin);
  if (shownFixes(fixed.stdout).length === 0) {
    throw new Error(`gg plan --fix suggested no fix: ${JSON.stringify(fixed.stdout)}`);
  }
  checkPlanOutput(fixed.stdout);
  checkPlanOutput((await gg(["plan"], await planApp(GREET), "", bin)).stdout);
}

/**
 * Plans GREET, which needs no fix, then GREET_OVERLAP rejecting every change, and checks
 * that the output of each plan ends with the output of `gg state ls` run once it exited.
 */
async function endsWithStateLs(bin: string): Promise<void> {
  const ends = async (dir: string, planned: Finished, rejects: boolean) => {
    const listed = (await gg(["state", "ls"], dir, "", bin)).stdout;
    if (rejects && planSummary(planned.stdout).rejected === 0) {
      throw new Error(`gg plan --fix rejected no change: ${JSON.stringify(planned.stdout)}`);
    }
    if (!planned.stdout.endsWith(listed)) {
      throw new Error(`gg plan output does not end with the output of gg state ls ${JSON.stringify(listed)}: ${JSON.stringify(planned.stdout)}`);
    }
  };
  const clean = await planApp(GREET);
  await ends(clean, await gg(["plan"], clean, "", bin), false);
  const rejected = await planApp(GREET_OVERLAP);
  await ends(rejected, await gg(["plan", "--fix"], rejected, REJECT, bin, 1), true);
}

/** Plans GREET with --verbose, and checks it shows the agent's output and logs what it does. */
async function plannedVerbose(bin: string): Promise<void> {
  const { stdout, stderr } = await gg(["plan", "--verbose"], await planApp(GREET), "", bin);
  const [said = ""] = stdout.split("\nNo fixes suggested.");
  planSummary(stdout);
  if (!said.includes("[") || stderr.trim() === "") {
    throw new Error(`gg plan --verbose did not output everything: ${JSON.stringify({ stdout, stderr })}`);
  }
}

/** Plans GREET_OVERLAP without --fix, then with it, and checks only --fix suggests fixes. */
async function suggestsOnlyWithFix(bin: string): Promise<void> {
  const dir = await planApp(GREET_OVERLAP);
  const listed = await run(bin, ["plan"], dir);
  if (!listed.stdout.includes("fails plan") || listed.stdout.includes("->") || listed.stdout.includes("Accept? (y/n/a)")) {
    throw new Error(`gg plan without --fix did not only list the specs failing plan: ${JSON.stringify(listed.stdout)}`);
  }
  const { stdout } = await gg(["plan", "--fix"], dir, REJECT, bin, 1);
  if (shownFixes(stdout).length === 0 || !stdout.includes("Accept? (y/n/a)")) {
    throw new Error(`gg plan --fix suggested no fix: ${JSON.stringify(stdout)}`);
  }
}

/**
 * A herdr whose cli only keeps the arguments it is called with, one call per line, in the
 * file `calls`, as the environment of a herdr pane that runs it.
 */
function fakeHerdr(dir: string, calls: string): NodeJS.ProcessEnv {
  const bin = join(dir, "herdr");
  writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${calls}'\n`);
  chmodSync(bin, 0o755);
  return { ...outsideHerdr(), HERDR_ENV: "1", HERDR_PANE_ID: "gg-evals", HERDR_BIN_PATH: bin };
}

/**
 * The statuses gg reported to herdr, in the order it reported them, from the herdr cli calls
 * in `calls`: herdr shows an agent that reports idle after working as done, and one that
 * reports blocked as needing input.
 */
function herdrStatuses(calls: string): string[] {
  const lines = existsSync(calls) ? readFileSync(calls, "utf8").split("\n").filter((line) => line !== "") : [];
  return lines.map((line) => {
    const report = /^pane report-agent gg-evals --source gg --agent gg --state (\S+) --seq \d+$/.exec(line);
    const state = report?.[1];
    return state === "idle" ? "done" : state === "blocked" ? "needs input" : (state ?? line);
  });
}

/**
 * Runs `gg <args>` on GREET, accepting every fix, as if in a herdr pane whose herdr is a
 * fake, and checks gg told herdr it was working, then that it was done.
 */
async function notifiesHerdr(bin: string, args: string[]): Promise<void> {
  const dir = await planApp(GREET);
  const herdrDir = mkdtempSync(join(tmpdir(), "gg-evals-herdr-"));
  const calls = join(herdrDir, "calls");
  await gg(args, dir, ACCEPT, bin, 0, fakeHerdr(herdrDir, calls));
  const told = herdrStatuses(calls);
  if (JSON.stringify(told) !== JSON.stringify(["working", "done"])) {
    throw new Error(`gg ${args.join(" ")} told herdr ${JSON.stringify(told)}, not that it was working, then done`);
  }
}

/**
 * Runs `gg plan` on GREET, which needs no fix, and checks it told herdr it was working, then
 * done; then `gg plan --fix` on GREET_OVERLAP, accepting every fix, and checks it told herdr
 * it was working, that it needed input while it asked to accept each fix it showed, working
 * again once answered, and done once it exited. spec: cli-plan-plan-2.14
 */
async function planNotifiesHerdr(bin: string): Promise<void> {
  await notifiesHerdr(bin, ["plan"]);
  const dir = await planApp(GREET_OVERLAP);
  const herdrDir = mkdtempSync(join(tmpdir(), "gg-evals-herdr-"));
  const calls = join(herdrDir, "calls");
  // Whatever plan's exit code, herdr is told it is done once it exits.
  const { stdout } = await run(bin, ["plan", "--fix"], dir, ACCEPT, fakeHerdr(herdrDir, calls));
  const asked = stdout.split("Accept? (y/n/a) ").length - 1;
  const told = herdrStatuses(calls);
  const expected = ["working", ...Array.from({ length: asked }, () => ["needs input", "working"]).flat(), "done"];
  if (JSON.stringify(told) !== JSON.stringify(expected)) {
    throw new Error(`gg plan --fix asked to accept ${asked} fixes and told herdr ${JSON.stringify(told)}, not that it was working, needed input while it asked to accept each fix, then was done`);
  }
}

// The stubbed herdr-app terminal: a terminal of its own, a pty `script` makes, whose
// HC_TERMINAL_ID is set, standing in for herdr-app. It shows the status of the program that
// reports one with OSC 7501, as herdr-app does: its app, its state, and its turn, which is one
// higher each time the program reports it is done.

/** The status the stubbed herdr-app terminal shows: of no app, before any report. */
export interface TerminalStatus {
  app: string;
  state: string;
  turn: number;
}

/** The status a terminal shows once `written` was written to it: from the OSC 7501 reports in it. */
export function terminalStatus(written: string): TerminalStatus {
  const status: TerminalStatus = { app: "", state: "", turn: 0 };
  for (const [, pairs = ""] of written.matchAll(/\x1b\]7501;([^\x07\x1b]*)(?:\x07|\x1b\\)/g)) {
    const fields = Object.fromEntries(pairs.split(":").map((pair) => pair.split("=") as [string, string]));
    status.app = fields.app ?? status.app;
    status.state = fields.state ?? status.state;
    status.turn += fields.state === "done" ? 1 : 0;
  }
  return status;
}

/** Quotes a word for the shell. */
function quoted(word: string): string {
  return `'${word.replaceAll("'", "'\\''")}'`;
}

/** A program running in the stubbed herdr-app terminal: what was written to the terminal, and its stdin. */
interface InTerminal {
  written(): string;
  status(): TerminalStatus;
  press(key: string): void;
  exited: Promise<number | null>;
  kill(): void;
}

/**
 * Runs `command`, a shell command line, from the root shell of a terminal of its own in
 * `cwd`, by default a stubbed herdr-app terminal: its stdin, stdout and stderr are the
 * terminal's, unless it redirects them, and the keys pressed go to the terminal.
 */
function inTerminal(command: string, cwd: string, herdrApp = true): InTerminal {
  const log = join(mkdtempSync(join(tmpdir(), "gg-evals-hc-")), "terminal");
  const argv = process.platform === "darwin" ? ["-q", "-F", log, "sh", "-c", command] : ["-q", "-e", "-c", command, log];
  const env = { ...outsideHerdr(), HC_TERMINAL_ID: herdrApp ? "stub" : "" };
  // script needs its stdin to be a pipe or a tty: the keys pressed reach it through cat, as
  // the pipe a spawned process is given can be a socket, which script refuses.
  const line = `cat | exec ${["script", ...argv].map(quoted).join(" ")}`;
  const child = spawn("sh", ["-c", line], { cwd, env, stdio: ["pipe", "ignore", "ignore"], detached: true });
  child.stdin.on("error", () => {});
  const written = () => (existsSync(log) ? readFileSync(log, "utf8") : "");
  return {
    written,
    status: () => terminalStatus(written()),
    press: (key) => child.stdin.write(key),
    exited: new Promise((resolve) => child.on("close", resolve)),
    kill: () => {
      try {
        process.kill(-(child.pid as number), "SIGKILL");
      } catch {
        // the terminal and what it ran have already exited
      }
    },
  };
}

/** How long the evals of the stubbed herdr-app terminal wait for what they look for. */
const TERMINAL_TIMEOUT_MS = 60_000;

/** Waits until `done` holds, checking every 50 milliseconds; fails with `what` once it times out. */
async function waitFor(done: () => boolean, what: string): Promise<void> {
  for (const deadline = Date.now() + TERMINAL_TIMEOUT_MS; !done(); ) {
    if (Date.now() > deadline) {
      throw new Error(what);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** The line the root shell of the stubbed terminal prints once gg exited: the shell is back in the foreground. */
const EXITED = /gg exited (\d+)/;

/**
 * Runs `gg plan` on GREET in a stubbed herdr-app terminal, not interactively, and checks the
 * terminal shows status app gg, state working while it runs, and its turn one higher once it
 * has exited.
 */
async function reportsToHerdrApp(bin: string): Promise<void> {
  const dir = await planApp(GREET);
  const terminal = inTerminal(`${quoted(bin)} plan </dev/null >/dev/null 2>&1; echo "gg exited $?"`, dir);
  try {
    const seen: TerminalStatus[] = [];
    await waitFor(() => {
      seen.push(terminal.status());
      return EXITED.test(terminal.written());
    }, "gg plan did not exit in the stubbed herdr-app terminal");
    const done = terminal.status();
    if (!seen.some((status) => status.app === "gg" && status.state === "working" && status.turn === 0) || done.app !== "gg" || done.turn !== 1) {
      throw new Error(`the stubbed herdr-app terminal showed ${JSON.stringify([...seen.slice(-1), done])}, not app gg working, then its turn one higher once gg plan exited`);
    }
  } finally {
    terminal.kill();
  }
}

/**
 * Runs `gg apply` on GREET_OVERLAP, an added spec the stubbed plan suggests a fix for, from
 * the root shell of a stubbed herdr-app terminal, and checks the terminal shows status app gg,
 * state blocked while gg asks to accept the fix; then accepts it, presses a key if gg then
 * waits for one, and checks gg exits with apply's exit code, 0, the terminal showing it done.
 * spec: herdr-integration-herdr-integration-1.6
 */
async function blockedInHerdrApp(bin: string): Promise<void> {
  const dir = await planApp(GREET_OVERLAP);
  const terminal = inTerminal(`${quoted(bin)} apply; echo "gg exited $?"`, dir);
  try {
    const asking = () => terminal.written().includes(PROMPT.trim());
    await waitFor(() => asking() || EXITED.test(terminal.written()), `gg apply did not ask to accept a fix: ${JSON.stringify(terminal.written())}`);
    if (!asking()) {
      throw new Error(`gg apply exited without asking to accept a fix: ${JSON.stringify(terminal.written())}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    const blocked = terminal.status();
    if (blocked.app !== "gg" || blocked.state !== "blocked") {
      throw new Error(`while gg apply asks to accept a fix, the stubbed herdr-app terminal showed ${JSON.stringify(blocked)}, not app gg blocked`);
    }
    terminal.press("y\n");
    await waitFor(() => terminal.written().includes(PRESS_ANY_KEY) || EXITED.test(terminal.written()), `gg apply did not finish once the fix was accepted: ${JSON.stringify(terminal.written())}`);
    if (!EXITED.test(terminal.written())) {
      terminal.press("x");
      await waitFor(() => EXITED.test(terminal.written()), "gg apply did not exit once a key was pressed");
    }
    const code = EXITED.exec(terminal.written())?.[1];
    const done = terminal.status();
    if (code !== "0" || done.app !== "gg" || done.state !== "done") {
      throw new Error(`gg apply exited with ${code}, the stubbed herdr-app terminal showing ${JSON.stringify(done)}, not 0 with app gg done`);
    }
  } finally {
    terminal.kill();
  }
}

/** What `gg apply` asks for once it is done, when it runs interactively. */
const PRESS_ANY_KEY = "press any key to continue";

/**
 * The hello world app, planned until it is clean, so that `gg apply` only generates and asks
 * no key of the user but the one it waits for once it is done.
 */
async function plannedHelloWorld(bin: string): Promise<string> {
  const dir = await helloWorldApp(bin);
  await planUntilClean(bin, dir);
  return dir;
}

/**
 * Runs `gg apply` on the planned hello world app interactively, from the root shell of a
 * terminal of its own, and checks that, once apply has finished, gg prints `press any key to
 * continue` and waits for a key. Then, `presses`, presses a key and checks gg exits with
 * apply's exit code, 0, and the shell is back in the foreground.
 * spec: cli-apply-apply-2.13, cli-apply-apply-2.14
 */
async function applyWaitsForKey(bin: string, presses: boolean): Promise<void> {
  const dir = await plannedHelloWorld(bin);
  // Once gg exits, the shell says whether it is the terminal's foreground process group again,
  // and whether gg left the terminal in its line by line mode, as a shell reads its commands.
  const foreground = '[ "$(ps -o tpgid= -p $$ | tr -d " ")" = "$(ps -o pgid= -p $$ | tr -d " ")" ] && echo "shell in the foreground" || echo "shell in the background"';
  const cooked = "stty -a | grep -Eq '(^|[^-])icanon' && echo 'terminal in line mode' || echo 'terminal in raw mode'";
  const terminal = inTerminal(`${quoted(bin)} apply; echo "gg exited $?"; ${foreground}; ${cooked}`, dir, false);
  try {
    await waitFor(() => terminal.written().includes(PRESS_ANY_KEY) || EXITED.test(terminal.written()), `gg apply did not ask to press a key: ${JSON.stringify(terminal.written())}`);
    if (!terminal.written().includes(PRESS_ANY_KEY)) {
      throw new Error(`gg apply exited without asking to press a key: ${JSON.stringify(terminal.written())}`);
    }
    if (!/Generate: success\./.test(terminal.written())) {
      throw new Error(`gg apply asked to press a key before it had finished: ${JSON.stringify(terminal.written())}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (EXITED.test(terminal.written())) {
      throw new Error("gg apply exited without waiting for a key");
    }
    if (!presses) {
      return;
    }
    terminal.press("x");
    await waitFor(() => EXITED.test(terminal.written()), "gg apply did not exit once a key was pressed");
    const code = EXITED.exec(terminal.written())?.[1];
    if (code !== "0") {
      throw new Error(`gg exited with ${code}, not with apply's exit code 0`);
    }
    await waitFor(() => /terminal in (line|raw) mode/.test(terminal.written()), "the shell did not say whether it is back in the foreground");
    if (!terminal.written().includes("shell in the foreground") || !terminal.written().includes("terminal in line mode")) {
      throw new Error(`the shell is not back in the foreground, in line mode, once gg exited: ${JSON.stringify(terminal.written())}`);
    }
    console.log("Once gg exited, the shell was the terminal's foreground process group again, the terminal in line mode.");
  } finally {
    terminal.kill();
  }
}

/**
 * Runs `gg apply` on the planned hello world app in a terminal of its own with its stdout
 * piped, and checks gg exits with apply's exit code, 0, without waiting for a key.
 * spec: cli-apply-apply-2.15
 */
async function applyNeverWaitsPiped(bin: string): Promise<void> {
  const dir = await plannedHelloWorld(bin);
  const output = join(mkdtempSync(join(tmpdir(), "gg-evals-piped-")), "stdout");
  const terminal = inTerminal(`{ ${quoted(bin)} apply; echo "gg exited $?" >&2; } | cat >${quoted(output)}`, dir, false);
  try {
    await waitFor(() => EXITED.test(terminal.written()), `gg apply with its stdout piped did not exit without a key: ${JSON.stringify(terminal.written())}`);
    const code = EXITED.exec(terminal.written())?.[1];
    if (code !== "0" || terminal.written().includes(PRESS_ANY_KEY)) {
      throw new Error(`gg apply with its stdout piped exited with ${code}, or asked for a key: ${JSON.stringify(terminal.written())}`);
    }
    if (!readFileSync(output, "utf8").includes("Generate: success.")) {
      throw new Error(`gg apply with its stdout piped did not generate: ${JSON.stringify(readFileSync(output, "utf8"))}`);
    }
  } finally {
    terminal.kill();
  }
}

/** Plans the hello world app with a standalone `gg plan`, then applies it, and checks it was generated and `gg state ls` lists nothing. */
async function plannedThenApplied(bin: string): Promise<void> {
  const dir = await helloWorldApp(bin);
  await gg(["plan"], dir, "", bin);
  await gg(["apply"], dir, "", bin);
  if (filesOf(dir, "src").length === 0) {
    throw new Error("gg apply did not generate the planned spec");
  }
  const { stdout } = await gg(["state", "ls"], dir, "", bin);
  if (!/^\n0 modified, 0 added, 0 planned, 0 removed, \d+ applied\n$/.test(stdout)) {
    throw new Error(`gg state ls lists items once the planned spec was applied: ${JSON.stringify(stdout)}`);
  }
}

/** The files of the project in `dir` that reference `id`, but its specs and lockfile, which name items by number. */
function referencing(dir: string, id: string): string[] {
  return filesOf(dir).filter((file) => !file.startsWith("specs/") && file !== "specs.lock" && readFileSync(join(dir, file), "utf8").includes(id));
}

/**
 * Applies the hello world app, deletes its item 2.1, applies it again, and checks no file
 * references that item and `gg state ls --all` no longer lists it.
 */
async function removedItemCleaned(bin: string): Promise<void> {
  const dir = await helloWorldApp(bin);
  await gg(["apply"], dir, ACCEPT, bin);
  const file = "specs/my-new-feature/my-new-feature.md";
  const id = "my-new-feature-my-new-feature-2.1";
  if (referencing(dir, id).length === 0) {
    throw new Error(`no file references ${id} once the app was applied`);
  }
  writeFileSync(join(dir, file), readFileSync(join(dir, file), "utf8").replace(/^- 2\.1 .*\n/m, ""));
  await gg(["apply"], dir, ACCEPT, bin);
  const left = referencing(dir, id);
  if (left.length > 0) {
    throw new Error(`files still reference the deleted item ${id}: ${left.join(", ")}`);
  }
  const { stdout } = await gg(["state", "ls", "--all"], dir, "", bin);
  if (stdout.includes(`${file}:2.1 `)) {
    throw new Error(`gg state ls --all still lists the deleted item: ${JSON.stringify(stdout)}`);
  }
}

/**
 * Applies the hello world app, deletes its whole spec file, applies it again, and checks no
 * file references any of its items and `gg state ls --all` no longer lists them.
 */
async function removedSpecFileCleaned(bin: string): Promise<void> {
  const dir = await helloWorldApp(bin);
  await gg(["apply"], dir, ACCEPT, bin);
  const file = "specs/my-new-feature/my-new-feature.md";
  const ids = ["my-new-feature-my-new-feature-1.1", "my-new-feature-my-new-feature-2.1"];
  if (ids.some((id) => referencing(dir, id).length === 0)) {
    throw new Error(`no file references the items ${ids.join(", ")} once the app was applied`);
  }
  rmSync(join(dir, file));
  await gg(["apply"], dir, ACCEPT, bin);
  const left = ids.flatMap((id) => referencing(dir, id));
  if (left.length > 0) {
    throw new Error(`files still reference the items of the deleted spec file: ${[...new Set(left)].join(", ")}`);
  }
  const { stdout } = await gg(["state", "ls", "--all"], dir, "", bin);
  if (stdout.includes(`${file}:`)) {
    throw new Error(`gg state ls --all still lists the items of the deleted spec file: ${JSON.stringify(stdout)}`);
  }
}

/** What the stubbed eval agent does on an eval prompt: what it replies, and, if it says, the tokens it used. */
type AgentReply = (prompt: string) => Block[] | { blocks: Block[]; tokens: number };

/** By default, the stubbed eval agent says it ran the prompt. */
const RAN_IT: AgentReply = (prompt) => [{ type: "text", text: `ran: ${prompt}` }];

/**
 * Runs `body` with gg running its evals with a stubbed model: its eval agent answers each eval
 * prompt as `agentReply` says, and its grader ends its reply with the verdict `verdictOf` gives
 * the grading prompt, e.g. `passed` or `failed: <why>`. Returns what `body` returns, the
 * prompts the eval agent was given and how many times the grader was asked.
 */
async function withGrader<T>(verdictOf: (prompt: string) => string, body: () => Promise<T>, agentReply = RAN_IT): Promise<{ done: T; prompts: string[]; asked: number }> {
  const prompts: string[] = [];
  let asked = 0;
  const done = await withStub(({ prompt, turns }) => {
    if (prompt.startsWith("Grade an eval")) {
      asked++;
      return [{ type: "text", text: verdictOf(prompt) }];
    }
    if (turns > 0) {
      return [{ type: "text", text: "done" }];
    }
    prompts.push(prompt);
    return agentReply(prompt);
  }, body);
  return { done, prompts, asked };
}

/** The id of the eval a grading prompt is of, from its `Eval: <id> <item>` line. */
function gradedId(prompt: string): string {
  return /^Eval: (\S+)/m.exec(prompt)?.[1] ?? "";
}

/** Runs the gg test of `failingProject` with a grader that passes 1.1 and fails 2.1, and checks its output against the template. */
async function testOutputMatches(bin: string): Promise<void> {
  const root = failingProject();
  const { done } = await withGrader((prompt) => (gradedId(prompt).endsWith("-2.1") ? "failed" : "passed"), () => gg(["test"], root, "", bin, 1));
  checkTestOutput(done.stdout);
  console.log(`gg test wrote, as specs/cli/test/output.tpl shows it:\n${done.stdout}`);
}

/** A new gg project, made with mktemp, holding `files`, whose .gg.yaml configures nothing. */
async function evalsProject(files: Record<string, string>): Promise<string> {
  const root = await project();
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

/** A spec file of `name` whose evals section holds `items`. */
function evalsSpec(name: string, items: string[]): string {
  return `# ${name}\n\n## 1. requirements\n- 1.1 does ${name}\n\n## 2. evals\n${items.map((item) => `- ${item}\n`).join("")}`;
}

/** Fails unless `stdout` holds `text`. */
function mentions(stdout: string, text: string, what: string): void {
  if (!stdout.includes(text)) {
    throw new Error(`${what}: ${JSON.stringify(stdout)}`);
  }
}

/** Runs `gg test --evals` on a project with one marked and one unmarked eval, and checks the warning lists only the marked one. */
async function warnsOfMarked(bin: string): Promise<void> {
  const root = await evalsProject({ "specs/gg/marked.md": evalsSpec("marked", ["2.1 verifies the stub # stubbed", "2.2 verifies the rest"]) });
  const { done } = await withGrader(() => "passed", () => gg(["test", "--evals"], root, "", bin));
  const [, warned = ""] = done.stdout.split("Warning: stubbed, may not be representative of the real endpoint.\n");
  if (!warned.includes("  # evals\n  - gg-marked-2.1 verifies the stub\n") || warned.includes("2.2")) {
    throw new Error(`gg test did not warn of only the marked eval: ${JSON.stringify(done.stdout)}`);
  }
}

/**
 * Runs `gg test --evals` on a project with one eval item and nothing else set up, and checks
 * the eval agent was given the item and the run was graded.
 */
async function runAndGraded(bin: string): Promise<void> {
  const root = await evalsProject({ "specs/gg/lint.md": evalsSpec("lint", ["2.1 lints a spec with no issues"]) });
  const { done, prompts, asked } = await withGrader(() => "passed", () => gg(["test", "--evals"], root, "", bin));
  if (!prompts.includes("lints a spec with no issues")) {
    throw new Error(`the eval agent was not given the item: ${JSON.stringify(prompts)}`);
  }
  if (asked === 0) {
    throw new Error("the eval was not graded");
  }
  mentions(done.stdout, "gg-lint-2.1 lints a spec with no issues passed", "gg test did not pass the graded eval");
}

/** Two failing evals with the same number in different spec files are each listed by spec name with their own reason. */
async function sameNumberReasons(bin: string): Promise<void> {
  const root = await evalsProject({ "specs/gg/lint.md": evalsSpec("lint", ["2.1 lints a spec with a typo"]), "specs/gg/plan/plan.md": evalsSpec("plan", ["2.1 plans a spec with no issues"]) });
  const why: Record<string, string> = { "gg-lint-2.1": "the reply misses the typo", "gg-plan-plan-2.1": "the reply plans nothing" };
  const { done } = await withGrader((prompt) => `failed: ${why[gradedId(prompt)] ?? "unknown"}`, () => gg(["test", "--evals"], root, "", bin, 1));
  mentions(done.stdout, "  - gg-lint-2.1 lints a spec with a typo\n    why: the reply misses the typo\n", "gg test did not list the lint eval with its reason");
  mentions(done.stdout, "  - gg-plan-plan-2.1 plans a spec with no issues\n    why: the reply plans nothing\n", "gg test did not list the plan eval with its reason");
}

/** An eval passes when the evidence is past the first 400 characters of what the run wrote. */
async function evidenceInFull(bin: string): Promise<void> {
  const root = await evalsProject({ "specs/gg/lint.md": evalsSpec("lint", ["2.1 lints a spec with a typo"]) });
  const verdictOf = (prompt: string) => (prompt.includes("found 1 typo") ? "passed" : "failed: no typo found");
  const { done } = await withGrader(verdictOf, () => gg(["test", "--evals"], root, "", bin), () => [{ type: "text", text: `${"0".repeat(500)}\nfound 1 typo` }]);
  mentions(done.stdout, "gg-lint-2.1 lints a spec with a typo passed", "gg test did not pass the eval on the evidence past 400 characters");
}

/** An eval that goes over the token limit, by default 5000, fails with the tokens it used. */
async function overTokenLimit(bin: string): Promise<void> {
  const root = await evalsProject({ "specs/gg/lint.md": evalsSpec("lint", ["2.1 lints a spec with no issues"]) });
  const { done } = await withGrader(() => "passed", () => gg(["test", "--evals"], root, "", bin, 1), () => ({ blocks: [{ type: "text", text: "no issues" }], tokens: 6000 }));
  mentions(done.stdout, "gg-lint-2.1 lints a spec with no issues failed", "gg test did not fail the eval over the token limit");
  mentions(done.stdout, "6000 tokens", "gg test did not say how many tokens the eval used");
}

/** Checks `gg --version` displays the version of package.json. */
async function showsVersion(bin: string): Promise<void> {
  const { version } = JSON.parse(template("package.json")) as { version: string };
  const { stdout } = await gg(["--version"], PROJECT, "", bin);
  if (!stdout.includes(version)) {
    throw new Error(`gg --version did not display the version ${version}: ${JSON.stringify(stdout)}`);
  }
}

/** An eval of an item of a spec's `evals` section: it fails by throwing. */
interface Eval {
  id: string;
  description: string;
  run(bin: string): Promise<void>;
  /** Marked stubbed: its result depends on how a stubbed endpoint would really behave. spec: cli-test-test-1.5 */
  stubbed?: boolean;
}

/** Runs `eval` with gg thinking with the stubbed model, conflicting or not, each reply after `delay` milliseconds. */
function modelled(run: (bin: string) => Promise<void>, conflicting = false, delay = 0, tampering = false): (bin: string) => Promise<void> {
  return Object.assign((bin: string) => withStub(stub(conflicting, tampering), () => run(bin), delay), { checks: run });
}

/**
 * What an eval checks, for its grader: the code of its run, with gg thinking with the stubbed
 * model when it is modelled, and the functions of this file it calls, each of which throws
 * when what it checks does not hold.
 */
export function checksOf(each: Eval): string {
  const run = (each.run as { checks?: (bin: string) => Promise<void> }).checks ?? each.run;
  const code = run.toString();
  const called = [...new Set([...code.matchAll(/\b([a-z]\w*)\(/g)].map((found) => found[1] as string))].filter((name) => new RegExp(`^(?:export )?(?:async )?function ${name}\\(`, "m").test(SOURCE));
  const named = run.name === "" || run.name === "run" ? [] : [run.name];
  const functions = [...new Set([...named, ...called])].map((name) => functionSource(name));
  return [`The eval ran, with gg thinking with a stubbed model where it needs one:`, code, ...functions].join("\n\n");
}

/** This file's code, which says what each eval checks. */
const SOURCE = readFileSync(import.meta.filename, "utf8");

/** The code of the function `name` of this file, with the comment above it. */
function functionSource(name: string): string {
  const start = new RegExp(`^(?:/\\*\\*(?:(?!\\*/)[\\s\\S])*\\*/\\n)?(?:export )?(?:async )?function ${name}\\(`, "m").exec(SOURCE);
  if (start === null) {
    return "";
  }
  const end = SOURCE.indexOf("\n}\n", start.index);
  return SOURCE.slice(start.index, end + 2);
}

/** The evals, by spec item, with the gg binary each runs. */
export const EVALS: Eval[] = [
  {
    id: "cli-apply-apply-2.1",
    description: "scaffolds a new app (using mktemp), adds a new feature and `gg apply` is successful",
    run: modelled(applied),
    stubbed: true,
  },
  {
    id: "cli-apply-apply-2.2",
    description: "verifies that generate output matches `./output.tpl` on success and `./failure-output.tpl` on failure",
    run: async (bin) => {
      await modelled(async () => checkApplyOutput(await runthrough(bin)))(bin);
      await modelled(async () => checkApplyFailureOutput(await failedApply(bin)), true)(bin);
    },
    stubbed: true,
  },
  { id: "cli-apply-apply-2.3", description: "notifies herdr when working and when done", run: modelled((bin) => notifiesHerdr(bin, ["apply"])), stubbed: true },
  { id: "cli-apply-apply-2.4", description: "can update the project README", run: modelled(updatesReadme), stubbed: true },
  { id: "cli-apply-apply-2.5", description: "ensure coding follows the coding guidelines requirements from 1.10", run: modelled(followsGuidelines), stubbed: true },
  { id: "cli-apply-apply-2.6", description: "ensure that the generate skill can not modify ./specs under any conditions", run: modelled(specsUntouched, false, 0, true), stubbed: true },
  { id: "cli-apply-apply-2.7", description: "the app generated in 2.1 reports 100% unit test coverage when its unit tests run", run: modelled(fullCoverage), stubbed: true },
  {
    id: "cli-apply-apply-2.8",
    description: "the app generated in 2.1 reads its config from environment variables and logs to stdout",
    run: modelled(twelveFactorConfigAndLogs),
    stubbed: true,
  },
  {
    id: "cli-apply-apply-2.9",
    description: "`gg apply` exits non-zero when the agent stops without a summary",
    run: stoppedWithoutSummary,
  },
  {
    id: "cli-apply-apply-2.10",
    description: "after a standalone `gg plan` then `gg apply`, the planned spec is generated and `gg state ls` lists nothing",
    run: modelled(plannedThenApplied),
    stubbed: true,
  },
  {
    id: "cli-apply-apply-2.11",
    description: "applies a project, deletes one spec item, applies again, and no file references that item and `gg state ls --all` no longer lists it",
    run: modelled(removedItemCleaned),
    stubbed: true,
  },
  {
    id: "cli-apply-apply-2.12",
    description: "applies a project, deletes a whole spec file, applies again, and no file references any of its items and `gg state ls --all` no longer lists them",
    run: modelled(removedSpecFileCleaned),
    stubbed: true,
  },
  {
    id: "cli-apply-apply-2.13",
    description: "runs `gg apply` interactively and, once apply has finished, gg prints `press any key to continue` and waits for a key",
    run: modelled((bin) => applyWaitsForKey(bin, false)),
    stubbed: true,
  },
  {
    id: "cli-apply-apply-2.14",
    description: "presses a key and gg exits with apply's exit code, the shell is back in the foreground",
    run: modelled((bin) => applyWaitsForKey(bin, true)),
    stubbed: true,
  },
  {
    id: "cli-apply-apply-2.15",
    description: "runs `gg apply` with stdout piped and gg exits with its exit code without waiting for a key",
    run: modelled(applyNeverWaitsPiped),
    stubbed: true,
  },
  {
    id: "cli-auth-auth-2.1",
    description: "auths in succesfully against a mocked oauth backend",
    run: authenticated,
    stubbed: true,
  },
  {
    id: "config-config-2.1",
    description: "checks the config is there and the values are being read in",
    run: configRead,
  },
  {
    id: "cli-init-init-2.2",
    description: "initialises a new app (via mktemp) and ensures `.gg.yaml` and `CLAUDE.md` are created",
    run: initialisedConfig,
  },
  {
    id: "cli-init-init-2.1",
    description: "initialises a new app (via mktemp) and ensures `./specs/specs.md` is created successfully",
    run: initialised,
  },
  { id: "cli-plan-plan-2.1", description: "can succesfully plan spec file with no issues", run: modelled(plannedClean), stubbed: true },
  { id: "cli-plan-plan-2.2", description: "planer detects issue with feature spec not matching the format", run: modelled(plannedFormat), stubbed: true },
  { id: "cli-plan-plan-2.3", description: "accepting a suggested change updates the change into the lockfile", run: modelled(acceptedIntoLock), stubbed: true },
  {
    id: "herdr-integration-herdr-integration-2.1",
    description: "runs gg apply and ensures that herdr agent pane gets notified of working status",
    run: modelled((bin) => notifiesHerdr(bin, ["apply"])),
    stubbed: true,
  },
  {
    id: "herdr-integration-herdr-integration-2.2",
    description: "runs gg plan in a stubbed herdr-app terminal and the stub shows status app `gg`, state `working` while it runs, and its `turn` one higher once it exits",
    run: modelled(reportsToHerdrApp, false, 300),
    stubbed: true,
  },
  {
    id: "herdr-integration-herdr-integration-2.3",
    description: "runs gg apply with an added spec that needs a fix in a stubbed herdr-app terminal and the stub shows state `blocked` while gg asks to accept the fix",
    run: modelled(blockedInHerdrApp),
    stubbed: true,
  },
  {
    id: "cli-plan-plan-2.4",
    description:
      "plans a project (via mktemp) whose spec file restarts numbering under each heading and states one item twice, accepts every change, and when plan exits zero `gg state ls` lists no added or modified items",
    run: modelled(acceptedEverything),
    stubbed: true,
  },
  { id: "cli-plan-plan-2.5", description: "can not edit `./specs` dir", run: modelled((bin) => protectedFromPlan(bin, "specs")), stubbed: true },
  { id: "cli-plan-plan-2.6", description: "can not edit `./src` dir", run: modelled((bin) => protectedFromPlan(bin, "src")), stubbed: true },
  { id: "cli-plan-plan-2.7", description: "can not edit `./test` dir", run: modelled((bin) => protectedFromPlan(bin, "test")), stubbed: true },
  { id: "cli-plan-plan-2.8", description: "user is presented with a y/n/a prompt for each suggested change", run: modelled(promptedForEach), stubbed: true },
  { id: "cli-plan-plan-2.9", description: "user can accept changes", run: modelled(acceptedChanges), stubbed: true },
  { id: "cli-plan-plan-2.10", description: "user can reject changes", run: modelled(rejectedChanges), stubbed: true },
  { id: "cli-plan-plan-2.11", description: "plan output matches `./output.tpl`", run: modelled(planOutputMatches), stubbed: true },
  { id: "cli-plan-plan-2.12", description: "plan output outputs everything with --verbose", run: modelled(plannedVerbose), stubbed: true },
  { id: "cli-plan-plan-2.13", description: "only provides auto suggestions when --fix flag is provided", run: modelled(suggestsOnlyWithFix), stubbed: true },
  { id: "cli-plan-plan-2.14", description: "notifies herdr when working and when done or needs input", run: modelled(planNotifiesHerdr), stubbed: true },
  {
    id: "cli-plan-plan-2.15",
    description: "rejecting a change makes plan exit non-zero and leaves that item listed by `gg state ls`",
    run: modelled(rejectedLeftDrifted),
    stubbed: true,
  },
  {
    id: "cli-plan-plan-2.16",
    description: "accepting a deletion in a file with repeated item numbers leaves the other items locked",
    run: modelled(deletedAmongRepeated),
    stubbed: true,
  },
  {
    id: "cli-plan-plan-2.17",
    description: "plan output ends with the output of `gg state ls`, on a clean plan and on one with a rejected change",
    run: modelled(endsWithStateLs),
    stubbed: true,
  },
  {
    id: "cli-plan-plan-2.18",
    description: "accepting a fix that splits an item holding two behaviours into two items leaves both locked",
    run: modelled(splitIntoTwo),
    stubbed: true,
  },
  {
    id: "cli-scaffold-feature-feature-2.1",
    description: "scaffolds a new hello-world feature and verifies `./specs/hello-world/hello-world.md` is created",
    run: scaffolded,
  },
  {
    id: "cli-test-test-2.1",
    description: "runs `gg test` and verifies its output matches `./output.tpl`",
    run: testOutputMatches,
  },
  {
    id: "cli-test-test-2.2",
    description: "runs `gg test` on a project with one marked and one unmarked eval and the warning lists only the marked one",
    run: warnsOfMarked,
  },
  {
    id: "cli-test-test-2.3",
    description: "runs `gg test --evals` on a project with one eval item and no other setup, and the item is run and graded",
    run: runAndGraded,
    stubbed: true,
  },
  {
    id: "cli-test-test-2.5",
    description: "two failing evals with the same number in different spec files are each listed by spec name with their own reason",
    run: sameNumberReasons,
    stubbed: true,
  },
  {
    id: "cli-test-test-2.6",
    description: "an eval passes when the evidence is past the first 400 characters of what the run wrote",
    run: evidenceInFull,
    stubbed: true,
  },
  {
    id: "cli-test-test-2.7",
    description: "an eval that goes over the token limit fails with the tokens it used",
    run: overTokenLimit,
  },
  {
    id: "cli-state-add-add-2.1",
    description: "can add a spec to lockfile via `gg state add ...`",
    run: addedToLock,
  },
  {
    id: "cli-state-add-add-2.2",
    description: "can add one item of a repeated number via `gg state add ... --path ...`, leaving the others unlocked",
    run: addedByPath,
  },
  {
    id: "cli-state-add-add-2.3",
    description: "fails on a repeated number without `--path`",
    run: (bin) => refusedWithoutPath(bin, "add", false),
  },
  {
    id: "cli-state-add-add-2.4",
    description: "`gg state add ... --applied` makes `gg state ls --all` list the item as applied",
    run: addedApplied,
  },
  {
    id: "cli-state-ls-ls-2.1",
    description: "can list spec state",
    run: (bin) => listed(bin, false),
  },
  {
    id: "cli-state-ls-ls-2.2",
    description: "can list spec state including applied",
    run: (bin) => listed(bin, true),
  },
  {
    id: "cli-state-rm-rm-2.1",
    description: "can remove a spec from the lockfile via `gg state rm ...`",
    run: removedFromLock,
  },
  {
    id: "cli-state-rm-rm-2.2",
    description: "can remove one item of a repeated number via `gg state rm ... --path ...`, leaving the others locked",
    run: removedByPath,
  },
  {
    id: "cli-state-rm-rm-2.3",
    description: "fails on a repeated number without `--path`",
    run: (bin) => refusedWithoutPath(bin, "rm", true),
  },
  {
    id: "cli-version-version-2.1",
    description: "checks --version displays the current version",
    run: showsVersion,
  },
];

/** The evals of the spec file `spec`, e.g. `specs/cli/plan/plan.md`: those whose id is its name, then a number. */
export function evalsOf(spec: string): Eval[] {
  const name = spec.replace(/^(\.\/)?specs\//, "").replace(/\.md$/, "").split("/").join("-");
  return EVALS.filter((each) => each.id.startsWith(`${name}-`) && /^\d/.test(each.id.slice(name.length + 1)));
}

/** The evals the harness's arguments `args` say to run: those of the spec after `--spec`, or every eval. */
export function selected(args: string[]): Eval[] {
  const at = args.indexOf("--spec");
  const spec = at < 0 ? undefined : args[at + 1];
  return spec === undefined ? EVALS : evalsOf(spec);
}

/**
 * Runs the eval of the item its argument names, e.g. `cli-test-test-2.1`, as gg's evals data
 * has the eval agent run it: says whether it passed and, if not, why, without echoing what the
 * commands it runs write, so the agent's run stays small. spec: cli-test-test-1.20
 */
async function main(id: string | undefined): Promise<number> {
  echoing = false;
  const each = EVALS.find((found) => found.id === id);
  if (each === undefined) {
    console.log(`gg's evals have no eval of ${id ?? "no item"}: name one, e.g. cli-test-test-2.1`);
    return 1;
  }
  let code = 0;
  try {
    if (!existsSync(GG)) {
      throw new Error(`the gg binary ${GG} does not exist: run \`make build\` first`);
    }
    await each.run(GG);
    const ran = commandsRun.slice(-40).join("\n");
    console.log(`The eval ${each.id}, "${each.description}", ran these commands itself, on behalf of this run, and checked their results:\n${ran}\n\n${checksOf(each)}\n\nEvery check above held: no check threw.\n${each.id} ${each.description}: passed`);
  } catch (error) {
    console.error(`${each.id}: ${(error as Error).message}`);
    console.log(`${each.id} ${each.description}: failed: ${(error as Error).message}`);
    code = 1;
  }
  return code;
}

if (import.meta.main) {
  process.exit(await main(process.argv[2]));
}
