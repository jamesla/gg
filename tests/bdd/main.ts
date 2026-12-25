// The step definitions of the bdds. They drive the gg binary, built from src before the
// first scenario, from outside: commands run, output, exit codes and files produced.

import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, relative } from "node:path";

import { After, BeforeAll, type DataTable, Given, setDefaultTimeout, Then, When } from "@cucumber/cucumber";
import { AstBuilder, GherkinClassicTokenMatcher, Parser } from "@cucumber/gherkin";
import { IdGenerator } from "@cucumber/messages";

import { type Answers, type Block, type Model, startModel } from "./support/model.ts";

/** The project the bdds are of. */
const PROJECT = join(import.meta.dirname, "../..");
/** Where the bdds keep the gg binary and the project directories of the scenarios. */
const TMP = mkdtempSync(join(tmpdir(), "gg-bdd-"));
/** The gg binary under test: the one named in the environment, or one built from src. */
const GG = process.env.GG_BIN ?? join(TMP, "gg");
const PROMPT = "Accept? (y/n) ";

setDefaultTimeout(60_000);

interface Finished {
  stdout: string;
  stderr: string;
  code: number | null;
}

/** Runs a command to its end, with `input` on its stdin. */
function finish(child: ChildProcess, input?: string): Promise<Finished> {
  const result = { stdout: "", stderr: "", code: null as number | null };
  child.stdout?.on("data", (chunk) => (result.stdout += chunk));
  child.stderr?.on("data", (chunk) => (result.stderr += chunk));
  child.stdin?.on("error", () => {});
  child.stdin?.end(input ?? "");
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve({ ...result, code }));
  });
}

BeforeAll(async function () {
  if (process.env.GG_BIN === undefined) {
    const build = spawn("bun", ["build", "--compile", "src/main.ts", "--outfile", GG], { cwd: PROJECT });
    const built = await finish(build);
    assert.equal(built.code, 0, `failed to build gg: ${built.stdout}${built.stderr}`);
  }
});

let scenarios = 0;

interface World {
  /** The project directory gg is run in. */
  dir?: string;
  /** The fake claude on the PATH gg is run with. */
  claudeBin?: string;
  /** True when pi keeps its settings and credentials in a directory of the scenario. */
  pi?: boolean;
  /** The fake model gg's agent talks to, and how it answers. */
  model?: Model;
  answers?: Answers;
  release?: () => void;
  /** A gg process started but not yet finished. */
  child?: ChildProcess;
  closed?: Promise<number | null>;
  stdout: string;
  stderr: string;
  code?: number | null;
  /** How much of stdout the scenario has seen gg show. */
  shown?: number;
  /** The keys pressed while gg ran. */
  keys?: string;
  /** The transcript of the claude session a hook is run in. */
  transcript?: string;
  /** The lockfile as it was when the scenario remembered it. */
  remembered?: Lockfile;
}

interface Lockfile {
  specs: { specFile: string; specNumber: string; specHash: string }[];
}

After(async function (this: World) {
  this.release?.();
  this.child?.kill();
  await this.model?.close();
});

/** The scenario's own project directory, created on first use. */
function dir(w: World): string {
  if (w.dir === undefined) {
    w.dir = join(TMP, `scenario-${scenarios++}`);
    mkdirSync(w.dir, { recursive: true });
  }
  return w.dir;
}

/** A directory of the scenario outside its project files, created on first use. */
function aside(w: World, name: string): string {
  const path = `${dir(w)}.${name}`;
  mkdirSync(path, { recursive: true });
  return path;
}

/** Writes an executable shell script standing in for claude, outside the project files. */
function fakeClaude(w: World, body: string): void {
  w.claudeBin = join(aside(w, "bin"), "claude");
  writeFileSync(w.claudeBin, `#!/bin/sh\n${body}\n`);
  chmodSync(w.claudeBin, 0o755);
}

/** A file next to the fake claude, used to pass information to or from it. */
function claudeFile(w: World, suffix: string): string {
  assert.ok(w.claudeBin, "no fake claude");
  return `${w.claudeBin}.${suffix}`;
}

/** Starts gg as the command line says, configured through its environment. */
function gg(w: World, line: string, env: Record<string, string> = {}): ChildProcess {
  const [bin, ...args] = line.split(/\s+/).filter((word) => word !== "");
  assert.equal(bin, "gg", "command must start with gg");
  const configured: Record<string, string> = {};
  if (w.claudeBin) {
    configured.PATH = `${dirname(w.claudeBin)}:${process.env.PATH ?? ""}`;
  }
  if (w.model || w.pi) {
    configured.PI_CODING_AGENT_DIR = aside(w, "pi");
  }
  if (w.model) {
    configured.GG_MODEL = "fake/fake";
  }
  return spawn(GG, args, { cwd: dir(w), env: { ...process.env, ...configured, ...env } });
}

async function run(w: World, line: string, input?: string, env?: Record<string, string>): Promise<void> {
  const { stdout, stderr, code } = await finish(gg(w, line, env), input);
  Object.assign(w, { stdout, stderr, code });
}

function docstring(text: string): string {
  return `${text.replace(/^\n+|\n+$/g, "")}\n`;
}

// The fake claude: gg never runs it.

/** Puts a fake claude, which records each time it is run, on the PATH gg is run with. */
Given("a fake claude on the PATH", function (this: World) {
  fakeClaude(this, 'echo run >> "$0.runs"\necho "[]"');
});

Then("claude was not run", function (this: World) {
  assert.ok(!existsSync(claudeFile(this, "runs")), "claude was run");
});

// The fake model: what gg's agent is answered when it asks its model.

/** What the agent's tools are called with when the fake model calls them. */
const WRITTEN = "written by the agent\n";

/**
 * The replies of a model that does what the table says, a row at a time: `thinks`,
 * `runs` a command, `calls` a tool, `writes` a file, `edits` one or `says` a text. A reply ends with
 * the tools the model calls: what follows them is its next reply.
 */
function replies(w: World, table: DataTable): Block[][] {
  const found: Block[][] = [[]];
  for (const [action, cell = ""] of table.raw()) {
    // `<project>` stands for the scenario's project directory.
    const what = cell.replaceAll("<project>", dir(w));
    const block: Block | undefined = {
      thinks: { type: "thinking" as const },
      says: { type: "text" as const, text: what },
      runs: { type: "tool" as const, name: "bash", input: { command: what } },
      writes: { type: "tool" as const, name: "write", input: { path: what, content: WRITTEN } },
      edits: { type: "tool" as const, name: "edit", input: { path: what, edits: [{ oldText: "one thing", newText: "edited by the agent" }] } },
      calls: { type: "tool" as const, name: what, input: { path: "README.md" } },
    }[action as string];
    assert.ok(block, `the fake model cannot ${action}`);
    let reply = found[found.length - 1] as Block[];
    if (block.type !== "tool" && reply.some((earlier) => earlier.type === "tool")) {
      found.push((reply = []));
    }
    reply.push(block);
  }
  return found;
}

/** Starts the fake model and sets pi up, outside the project files, to ask it. */
async function fakeModel(w: World, answers: Answers): Promise<void> {
  await w.model?.close();
  w.answers = answers;
  w.model = await startModel(answers);
  const fake = { baseUrl: w.model.url, api: "anthropic-messages", apiKey: "fake", models: [{ id: "fake", reasoning: true }] };
  writeFileSync(join(aside(w, "pi"), "models.json"), JSON.stringify({ providers: { fake } }));
}

async function fakeModelInTurn(this: World, table: DataTable): Promise<void> {
  await fakeModel(this, { replies: replies(this, table) });
}
Given("a fake model that in turn:", fakeModelInTurn);
When("the model will in turn:", fakeModelInTurn);

Given("a fake model that fails with {string}", async function (this: World, error: string) {
  await fakeModel(this, { replies: [], error });
});

/** The model fails the first request it is asked, then does what the table says. */
Given("a fake model that fails with {string} once, then in turn:", async function (this: World, error: string, table: DataTable) {
  await fakeModel(this, { replies: [[], ...replies(this, table)], error, failures: 1 });
});

/** The model's lint output: what it says, in one reply, when it is asked to lint. */
async function fakeModelLintOutput(this: World, output: string): Promise<void> {
  await fakeModel(this, { replies: [[{ type: "text", text: docstring(output) }]] });
}
Given("a fake model whose lint output is:", fakeModelLintOutput);
When("the model's lint output will be:", fakeModelLintOutput);

/** The model says the text, all of it in one reply. */
Given("a fake model that says:", async function (this: World, text: string) {
  await fakeModel(this, { replies: [[{ type: "text", text: docstring(text) }]] });
});

/** The model says each row, one reply at a time: a row is what it says when asked again. */
Given("a fake model that replies in turn:", async function (this: World, table: DataTable) {
  await fakeModel(this, { replies: table.raw().map(([text = ""]) => [{ type: "text" as const, text }]) });
});

/** The model says the first text and calls a tool, then waits to be released before saying the second. */
Given("a fake model that says {string} then waits before saying {string}", async function (this: World, first: string, second: string) {
  const released = new Promise<void>((resolve) => (this.release = resolve));
  const reply: Block[] = [{ type: "text", text: first }, { type: "tool", name: "bash", input: { command: "true" } }];
  await fakeModel(this, { replies: [reply, [{ type: "text", text: second }]], released });
});

/** What the model was asked first: the request, as the anthropic messages api takes it. */
function firstRequest(w: World): { system: unknown; messages: { role: string; content: { text: string }[] }[]; tools: { name: string }[] } {
  assert.ok(w.model?.requests[0], "the model was not asked");
  return JSON.parse(w.model.requests[0]);
}

/** The instructions of a skill of the project: its file without its frontmatter. */
function skillInstructions(name: string): string {
  return skillFile(name).split("\n---\n").slice(1).join("\n---\n").trim();
}

/** What the model was asked first, as the user. */
function firstPrompt(w: World): string {
  const [message] = firstRequest(w).messages;
  assert.equal(message?.role, "user");
  return message.content.map((block) => block.text).join("");
}

Then("the model was asked to follow the claude skill {string}", function (this: World, name: string) {
  assert.equal(firstPrompt(this), skillInstructions(name));
});

/** What the model was asked, as the user, in its request `n` (from 1). */
function promptOf(w: World, n: number): string | undefined {
  const body = w.model?.requests[n - 1];
  if (body === undefined) {
    return undefined;
  }
  const [message] = (JSON.parse(body) as { messages: { role: string; content: { text: string }[] }[] }).messages;
  return message?.role === "user" ? message.content.map((block) => block.text).join("") : undefined;
}

Then("the model was asked, in its request {int}, to follow the claude skill {string}", function (this: World, n: number, name: string) {
  assert.equal(promptOf(this, n), skillInstructions(name));
});

Then("the model was never asked to follow the claude skill {string}", function (this: World, name: string) {
  const asked = (this.model?.requests ?? []).map((_, n) => promptOf(this, n + 1));
  assert.ok(!asked.includes(skillInstructions(name)), `the model was asked to follow the claude skill ${name}`);
});

/** The skill's instructions, then the file of the skill they link to, as it is. */
Then("the model was asked to follow the claude skill {string} with its file {string}", function (this: World, name: string, file: string) {
  const content = readFileSync(join(PROJECT, ".claude/skills", name, file), "utf8").trim();
  assert.ok(skillInstructions(name).includes(`](${file})`), `the skill ${name} does not link ${file}`);
  assert.equal(firstPrompt(this), `${skillInstructions(name)}\n\n[${file}](${file}):\n\n\`\`\`json\n${content}\n\`\`\``);
});

/** Pi asks a model as a coding agent, giving it pi's tools. */
Then("the model was asked as pi asks a model", function (this: World) {
  const request = firstRequest(this);
  assert.match(JSON.stringify(request.system), /running inside pi, a coding agent harness/);
  const tools = request.tools.map((tool) => tool.name);
  for (const tool of ["read", "bash", "edit", "write"]) {
    assert.ok(tools.includes(tool), `the model was not given the tool ${tool}: ${tools}`);
  }
});

/** What the agent told the model, after the model's first reply: its tools' results. */
Then("the model was told {string}", function (this: World, expected: string) {
  const told = (this.model?.requests ?? []).slice(1).join("\n");
  assert.ok(told.includes(expected), `the model was not told ${expected}: ${told}`);
});

Then("the model was asked {int} time(s)", function (this: World, times: number) {
  assert.equal(this.model?.requests.length, times);
});

Then("the model was not asked", function (this: World) {
  assert.equal(this.model?.requests.length, 0);
});

// Pi's credentials.

/** The file pi keeps its credentials in, in the scenario's own directory for pi. */
function credentialsFile(w: World): string {
  return join(aside(w, "pi"), "auth.json");
}

Given("a new directory for pi's credentials", function (this: World) {
  this.pi = true;
  assert.ok(!existsSync(credentialsFile(this)), "the directory already holds credentials");
});

Given("a credentials file of pi that everyone can read", function (this: World) {
  this.pi = true;
  writeFileSync(credentialsFile(this), "{}\n");
  chmodSync(credentialsFile(this), 0o644);
});

Then("no credentials are stored", function (this: World) {
  const file = credentialsFile(this);
  assert.deepEqual(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}, {});
});

Then("only its owner can read or write pi's credentials file", function (this: World) {
  assert.equal(lstatSync(credentialsFile(this)).mode & 0o777, 0o600);
});

// Running gg.

/** The scenario's project directory is created new and empty. */
Given("a new temporary directory that I navigate into", function (this: World) {
  assert.deepEqual(readdirSync(dir(this)), [], "the directory is not empty");
});

function fileContaining(this: World, path: string, content: string): void {
  const file = join(dir(this), path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, docstring(content));
}
Given("a file {string} containing:", fileContaining);
When("the file {string} is changed to:", fileContaining);

When("I run {string}", async function (this: World, line: string) {
  await run(this, line);
});

When("I run {string} with {string} set to {string}", async function (this: World, line: string, name: string, value: string) {
  await run(this, line, undefined, { [name]: value });
});

When("I run {string} and press {string}", async function (this: World, line: string, keys: string) {
  this.keys = keys;
  await run(this, line, keys);
});

When("I start {string}", function (this: World, line: string) {
  const child = (this.child = gg(this, line));
  Object.assign(this, { stdout: "", stderr: "" });
  child.stdout?.on("data", (chunk) => (this.stdout += chunk));
  child.stderr?.on("data", (chunk) => (this.stderr += chunk));
  this.closed = new Promise((resolve) => child.on("close", resolve));
});

/** Waits for what gg has written to be `done` or, failing that, for `wait` milliseconds. */
async function until(wait: number, done: () => boolean): Promise<boolean> {
  for (const deadline = Date.now() + wait; !done(); ) {
    if (Date.now() > deadline) {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return true;
}

/** Waits (up to 5s) for `expected` to appear on a stream of the running gg. */
async function shows(w: World, stream: "stdout" | "stderr", expected: string): Promise<void> {
  const shown = await until(5000, () => w[stream].includes(expected));
  assert.ok(shown, `${JSON.stringify(expected)} was not shown on ${stream}; stdout so far: ${JSON.stringify(w.stdout)}, stderr so far: ${JSON.stringify(w.stderr)}`);
}

Then("stdout shows {string} while the model is still waiting", async function (this: World, expected: string) {
  await shows(this, "stdout", expected);
  assert.ok(await until(5000, () => this.model?.requests.length === 2), "the model was not asked again");
  assert.ok(this.child?.exitCode === null, "gg had already finished");
});

/** Waits for gg to show `first` and, after it, `then`, since the last answer. */
Then("stdout shows {string} and then {string}", async function (this: World, first: string, then: string) {
  const from = (this.shown ??= 0);
  const shown = () => {
    const at = this.stdout.indexOf(first, from);
    return at >= 0 && this.stdout.indexOf(then, at) >= 0;
  };
  assert.ok(await until(5000, shown), `stdout so far: ${JSON.stringify(this.stdout)}`);
  this.shown = this.stdout.length;
});

/** Gives gg half a second to show more than it should. */
Then("stdout does not yet show {string}", async function (this: World, unexpected: string) {
  await until(500, () => false);
  assert.ok(!this.stdout.includes(unexpected), `stdout so far: ${JSON.stringify(this.stdout)}`);
});

/** Types a line and ends it, as the enter key does. */
When("I enter {string}", function (this: World, line: string) {
  assert.ok(this.child?.stdin, "gg was not started");
  this.child.stdin.write(`${line}\n`);
});

Then("the project directory is empty", function (this: World) {
  assert.deepEqual(readdirSync(dir(this)), []);
});

When("I press {string}", function (this: World, keys: string) {
  assert.ok(this.child?.stdin, "gg was not started");
  this.child.stdin.write(keys);
});

/** Records the rest of what the started gg writes, and its exit code. */
async function finishStarted(w: World): Promise<void> {
  assert.ok(w.child, "gg was not started");
  w.child.stdin?.end();
  w.code = await w.closed;
  w.child = undefined;
}

Then("gg finishes with exit code {int}", async function (this: World, code: number) {
  await finishStarted(this);
  assert.equal(this.code, code, `stderr: ${this.stderr}`);
});

When("the model is allowed to finish", async function (this: World) {
  this.release?.();
  await finishStarted(this);
});

Then("the exit code is {int}", function (this: World, code: number) {
  assert.equal(this.code, code, `stderr: ${this.stderr}`);
});

Then("stdout is {string}", function (this: World, expected: string) {
  assert.equal(this.stdout.replace(/\n+$/, ""), expected);
});

Then("stdout is:", function (this: World, expected: string) {
  assert.equal(this.stdout, docstring(expected));
});

Then("stdout is empty", function (this: World) {
  assert.equal(this.stdout, "");
});

Then("stdout mentions {string}", function (this: World, expected: string) {
  assert.ok(this.stdout.includes(expected), `stdout: ${this.stdout}`);
});

Then("stdout mentions:", function (this: World, expected: string) {
  assert.ok(this.stdout.includes(docstring(expected)), `stdout: ${this.stdout}`);
});

Then("stdout does not mention {string}", function (this: World, unexpected: string) {
  assert.ok(!this.stdout.includes(unexpected), `stdout: ${this.stdout}`);
});

Then("stderr is empty", function (this: World) {
  assert.equal(this.stderr, "");
});

Then("stderr is {string}", function (this: World, expected: string) {
  assert.equal(this.stderr.replace(/\n+$/, ""), expected);
});

Then("stderr does not mention {string}", function (this: World, unexpected: string) {
  assert.ok(!this.stderr.includes(unexpected), `stderr: ${this.stderr}`);
});

Then("stderr mentions {string}", function (this: World, expected: string) {
  assert.ok(this.stderr.includes(expected), `stderr: ${this.stderr}`);
});

Then("I was prompted with {string} {int} times", function (this: World, prompt: string, times: number) {
  assert.equal(this.stdout.split(prompt).length - 1, times, `stdout: ${this.stdout}`);
});

/**
 * What a terminal shows of a run of gg: its stdout with, after each prompt, the key the
 * user pressed to answer it, which the terminal echoes and ends the line with.
 */
Then("the terminal, with the keys I pressed, shows:", function (this: World, expected: string) {
  const [first, ...parts] = this.stdout.split(PROMPT);
  const keys = [...(this.keys ?? "")];
  assert.ok(parts.length <= keys.length, "more prompts than keys pressed");
  const terminal = first + parts.map((part, n) => `${PROMPT}${keys[n]}\n${part}`).join("");
  // The docstring loses the blank line gg's output starts with.
  assert.equal(terminal, `\n${docstring(expected)}`);
});

/**
 * The lines of the log as a terminal shows them once gg is done: a line written again
 * from its start (after a carriage return) replaces what the line showed before.
 */
Then("the running log on stderr is:", function (this: World, expected: string) {
  const shown = this.stderr.split(/(?<=\n)/).map((line) => line.split("\r").pop());
  assert.equal(shown.join(""), docstring(expected), `stderr: ${JSON.stringify(this.stderr)}`);
});

Then("the file {string} does not exist", function (this: World, path: string) {
  assert.ok(!existsSync(join(dir(this), path)), `${path} exists`);
});

Then("the file {string} does not mention {string}", function (this: World, path: string, unexpected: string) {
  const content = readFileSync(join(dir(this), path), "utf8");
  assert.ok(!content.includes(unexpected), `${path}: ${content}`);
});

Then("the file {string} contains:", function (this: World, path: string, expected: string) {
  assert.equal(readFileSync(join(dir(this), path), "utf8"), docstring(expected));
});

// The project's claude skills and hooks.

function skillFile(name: string): string {
  return readFileSync(join(PROJECT, ".claude/skills", name, "SKILL.md"), "utf8");
}

Then("the project has a claude skill called {string}", function (name: string) {
  assert.ok(skillFile(name).includes(`name: ${name}\n`), `the skill ${name} is not named`);
});

/** The project's files under `root`, leaving out what git does and what builds leave behind. */
function projectFiles(root: string): string[] {
  const skipped = [".git", "target", "result", "node_modules", "coverage", "tmp"];
  return readdirSync(root).flatMap((name) => {
    const path = join(root, name);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink() || skipped.includes(name)) {
      return [];
    }
    return stat.isDirectory() ? projectFiles(path) : [path];
  });
}

/** Records a claude session whose transcript holds `entry`, after a plain prompt. */
function session(w: World, entry?: Record<string, unknown>): void {
  const prompt = { type: "user", message: { role: "user", content: "please tidy up the generate skill" } };
  w.transcript = join(dir(w), "transcript.jsonl");
  writeFileSync(w.transcript, [prompt, ...(entry ? [entry] : [])].map((line) => `${JSON.stringify(line)}\n`).join(""));
}

Given("claude is running no skill", function (this: World) {
  session(this);
});

/** The user started the skill as a slash command. */
Given("claude is running the {string} skill", function (this: World, skill: string) {
  const content = `<command-message>${skill}</command-message>\n<command-name>/${skill}</command-name>`;
  session(this, { type: "user", message: { role: "user", content } });
});

/** Claude started the skill itself, with its Skill tool. */
Given("claude is running the {string} skill, started by the tool", function (this: World, skill: string) {
  const call = { type: "tool_use", id: "toolu_1", name: "Skill", input: { skill } };
  session(this, { type: "assistant", message: { role: "assistant", content: [call] } });
});

/** The PreToolUse hook commands the project's claude settings register for `tool`. */
function hookCommands(tool: string): string[] {
  const settings = JSON.parse(readFileSync(join(PROJECT, ".claude/settings.json"), "utf8"));
  const entries: { matcher?: string; hooks?: { command?: string }[] }[] = settings.hooks?.PreToolUse ?? [];
  const matching = entries.filter(({ matcher = "" }) => matcher === "" || matcher.split("|").includes(tool));
  return matching.flatMap((entry) => (entry.hooks ?? []).flatMap((hook) => hook.command ?? []));
}

/** Runs hook commands with `input` on stdin, stopping at the first that blocks. */
async function runHooks(w: World, commands: string[], input: Record<string, unknown>): Promise<void> {
  w.code = 0;
  for (const command of commands) {
    // The hooks are run by the gg under test, not by the last build's.
    const env = { ...process.env, CLAUDE_PROJECT_DIR: PROJECT, GG_BIN: GG };
    const { stderr, code } = await finish(spawn("sh", ["-c", command], { env }), JSON.stringify(input));
    Object.assign(w, { stderr, code });
    if (code !== 0) {
      break;
    }
  }
}

/** Runs the hooks claude would run before using `tool` on `file`, as claude runs them. */
When("claude tries to {string} the file {string}", async function (this: World, tool: string, file: string) {
  const pathKey = tool === "NotebookEdit" ? "notebook_path" : "file_path";
  const input = {
    hook_event_name: "PreToolUse",
    cwd: PROJECT,
    transcript_path: this.transcript ?? null,
    tool_name: tool,
    tool_input: { [pathKey]: join(PROJECT, file) },
  };
  await runHooks(this, hookCommands(tool), input);
});

/** The Stop hook commands a project skill registers in its frontmatter. */
function skillStopHookCommands(name: string): string[] {
  const frontmatter = skillFile(name).split("---\n")[1] ?? "";
  const stop = frontmatter.split("\n  Stop:\n")[1] ?? "";
  const commands = stop.split("\n").filter((line) => line.trim().startsWith("command:"));
  return commands.map((line) => line.trim().slice("command:".length).trim().replace(/^'|'$/g, ""));
}

/**
 * Runs the hooks claude would run when the skill is about to stop with the docstring as
 * its final message, as claude runs them.
 */
When("the claude skill {string} outputs:", async function (this: World, name: string, output: string) {
  assert.ok(!output.includes("<output>"), "the outline's example was not filled in");
  const input = { hook_event_name: "Stop", cwd: PROJECT, stop_hook_active: false, last_assistant_message: docstring(output).trimEnd() };
  const commands = skillStopHookCommands(name);
  assert.ok(commands.length > 0, `the skill ${name} has no Stop hook`);
  await runHooks(this, commands, input);
});

/** Exit code 2 is how a hook blocks a tool call, or claude from stopping. */
Then("the hook blocks it", function (this: World) {
  assert.equal(this.code, 2, `stderr: ${this.stderr}`);
});

Then("the hook allows it", function (this: World) {
  assert.equal(this.code, 0, `stderr: ${this.stderr}`);
});

/** The position of a numbered step heading, such as "### 2. Generate bdds", in a skill. */
function stepPosition(skill: string, step: string): number {
  const at = skill.split("\n").findIndex((line) => line.startsWith("#") && line.endsWith(step));
  assert.ok(at >= 0, `the skill has no step ${JSON.stringify(step)}`);
  return at;
}

Then("the claude skill {string} has the step {string} before the step {string}", function (name: string, first: string, second: string) {
  const skill = skillFile(name);
  assert.ok(stepPosition(skill, first) < stepPosition(skill, second));
});

function skillMentions(name: string, text: string): void {
  assert.ok(skillFile(name).includes(text), `the skill ${name} does not mention ${JSON.stringify(text)}`);
}
Then("the claude skill {string} mentions {string}", skillMentions);

// make and the build.

/** Asks make to print the commands a task would run, without running them. */
When("I ask make what {string} would run", async function (this: World, line: string) {
  const [bin, ...args] = line.split(/\s+/);
  assert.equal(bin, "make", "command must start with make");
  const { stdout, stderr, code } = await finish(spawn("make", ["--dry-run", ...args], { cwd: PROJECT }));
  Object.assign(this, { stdout, stderr, code });
});

Then("make would run {string}", function (this: World, command: string) {
  assert.ok(this.stdout.split("\n").some((line) => line.trim() === command), `make would run: ${this.stdout}`);
});

Then("make would run no command that runs {string}", function (this: World, program: string) {
  const runs = this.stdout.split("\n").filter((line) => line.split(/\s+/).includes(program));
  assert.deepEqual(runs, [], `make would run: ${this.stdout}`);
});

/**
 * The flake installs gg as a nix package: its default package, for the system the bdds
 * run on, evaluates to a gg derivation that installs the binary into bin.
 */
When("I ask nix for the name of the project's default package", async function (this: World) {
  const apply = "p: p.${builtins.currentSystem}.default.name";
  const { stdout, stderr, code } = await finish(spawn("nix", ["eval", "--impure", "--raw", ".#packages", "--apply", apply], { cwd: PROJECT }));
  Object.assign(this, { stdout, stderr, code });
});

Then("the package is named {string} and installs the binary {string}", function (this: World, name: string, bin: string) {
  assert.equal(this.code, 0, `nix eval failed: ${this.stderr}`);
  assert.match(this.stdout, new RegExp(`^${name}-[0-9.]+$`), `the default package is ${this.stdout}`);
  assert.ok(projectFile("flake.nix").includes(`$out/bin/${bin}`), `flake.nix does not install bin/${bin}`);
});

function projectFile(path: string): string {
  return readFileSync(join(PROJECT, path), "utf8");
}

// The eval harness of specs/evals.md, which the bdds check without running it.

const HARNESS = "evals/e2e.ts";

function harness(): string {
  return projectFile(HARNESS);
}

function harnessMentions(text: string): void {
  assert.ok(harness().includes(text), `the eval harness does not mention ${JSON.stringify(text)}`);
}

Then("the eval harness mentions {string}", harnessMentions);

Then("the eval harness does not mention {string}", function (text: string) {
  assert.ok(!harness().includes(text), `the eval harness mentions ${JSON.stringify(text)}`);
});

/** The position of the step `name` in the harness's list of steps. */
function harnessStep(name: string): number {
  const at = harness().indexOf(`name: ${JSON.stringify(name)},`);
  assert.ok(at >= 0, `the eval harness has no step ${JSON.stringify(name)}`);
  return at;
}

Then("the eval harness has the step {string} before the step {string}", function (first: string, second: string) {
  assert.ok(harnessStep(first) < harnessStep(second), `${first} is not before ${second}`);
});

Then("the eval harness runs {string} with {string}", function (command: string, args: string) {
  harnessMentions(`run(${JSON.stringify(command)}, ${JSON.stringify(args.split(" "))}`);
});

Then("the eval harness runs gg with the arguments {string}", function (args: string) {
  harnessMentions(`gg([${args.split(" ").map((arg) => JSON.stringify(arg)).join(", ")}]`);
});

Then("the eval harness writes to {string}", function (path: string) {
  harnessMentions(`writeFileSync(join(dir, ${JSON.stringify(path)})`);
});

/** The harness runs the binary at `path` in the project, and only it, as gg. */
Then("the eval harness runs the gg binary {string}", function (path: string) {
  harnessMentions(`const GG = join(PROJECT, ${JSON.stringify(path)});`);
  harnessMentions("spawn(command, args, { cwd, env: process.env })");
  assert.ok(!harness().includes("GG_BIN"), "the eval harness runs a gg named in the environment");
});

/** Imports the harness's check of the output of `gg generate`; importing it runs no step. */
async function checkGenerateOutput(): Promise<(stdout: string) => void> {
  const module = await import(join(PROJECT, HARNESS));
  return module.checkGenerateOutput;
}

Then("the eval harness accepts as gg generate output:", async function (output: string) {
  (await checkGenerateOutput())(docstring(output));
});

Then("the eval harness rejects as gg generate output {string}", async function (output: string) {
  const check = await checkGenerateOutput();
  assert.throws(() => check(`${output.replaceAll("\\n", "\n")}\n`));
});

/** Imports the harness's table of evals; importing it runs no step. */
Then(
  "the eval harness, when eval {string} {word} and eval {string} {word}, shows the table:",
  async function (first: string, firstResult: string, second: string, secondResult: string, expected: string) {
    const module = await import(join(PROJECT, HARNESS));
    const passed = { [first]: firstResult === "passes", [second]: secondResult === "passes" };
    assert.equal(module.evalsTable(passed), docstring(expected));
  },
);

/** The harness runs on its own: it needs neither the bdds, their runner nor gg's src. */
Then("the eval harness is a standalone program at {string}", function (path: string) {
  assert.equal(path, HARNESS);
  const imports = [...harness().matchAll(/^import .* from "(.+)";$/gm)].map((found) => found[1] as string);
  assert.ok(imports.length > 0, "the eval harness imports nothing");
  for (const imported of imports) {
    assert.ok(imported.startsWith("node:"), `the eval harness imports ${imported}`);
  }
  harnessMentions("if (import.meta.main) {");
});

/** No profile of the bdd runner reaches the harness, and no bdd starts it. */
Then("no bdd of the project runs the eval harness", function () {
  for (const [name, profile] of Object.entries(JSON.parse(projectFile("cucumber.json")) as Record<string, { paths: string[] }>)) {
    for (const path of profile.paths) {
      assert.ok(path.startsWith("tests/bdd/"), `the cucumber profile ${name} runs ${path}`);
    }
  }
  for (const file of projectFiles(join(PROJECT, "tests")).filter((file) => extname(file) === ".ts")) {
    const code = readFileSync(file, "utf8");
    assert.ok(!/spawn\([^)]*(evals\/|HARNESS)/.test(code), `${relative(PROJECT, file)} runs the eval harness`);
  }
});

/** The flake's default package is the typescript src, compiled into the binary it installs. */
Then("the project's nix build is of the typescript package {string}", function (name: string) {
  const flake = projectFile("flake.nix");
  assert.ok(flake.includes(`bun build --compile src/main.ts --outfile ${name}`), "flake.nix does not compile the typescript src");
  assert.ok(flake.includes(`cp ${name} $out/bin/${name}`), `flake.nix does not install the binary ${name}`);
  const manifest = JSON.parse(projectFile("package.json"));
  assert.equal(manifest.name, name);
  assert.deepEqual(manifest.bin, { [name]: "src/main.ts" });
  assert.ok(existsSync(join(PROJECT, "tsconfig.json")), "the project has no tsconfig.json");
});

Then("every file of the project's src is typescript", function () {
  const files = projectFiles(join(PROJECT, "src"));
  assert.ok(files.length > 0, "the project has no src");
  for (const file of files) {
    assert.equal(extname(file), ".ts", `${file} is not typescript`);
  }
});

/** The files of src, leaving out the unit tests, which are not part of gg. */
function srcFiles(): string[] {
  return projectFiles(join(PROJECT, "src")).filter((file) => !file.endsWith(".test.ts"));
}

/**
 * Src runs no other program: no file of it starts a process, which running claude's
 * command line would take.
 */
Then("no file of the project's src runs another program", function () {
  const files = srcFiles();
  assert.ok(files.length > 0, "the project has no src");
  for (const file of files) {
    const code = readFileSync(file, "utf8");
    for (const runs of ["node:child_process", "Bun.spawn", "Bun.$", "from \"bun\""]) {
      assert.ok(!code.includes(runs), `${relative(PROJECT, file)} uses ${runs}`);
    }
  }
});

/**
 * Src is grouped by feature: each feature has a folder of its own holding its code, and
 * only the entry point of the binary and type declarations are outside them.
 */
Then("the project's src has a folder per feature:", function (table: DataTable) {
  const src = join(PROJECT, "src");
  for (const [feature = ""] of table.raw()) {
    const folder = join(src, feature);
    assert.ok(existsSync(folder) && lstatSync(folder).isDirectory(), `src has no folder ${feature}`);
    assert.ok(projectFiles(folder).some((file) => file.endsWith(".ts") && !file.endsWith(".test.ts")), `src/${feature} holds no code`);
  }
  const loose = readdirSync(src).filter((name) => lstatSync(join(src, name)).isFile());
  assert.deepEqual(loose.filter((name) => name !== "main.ts" && !name.endsWith(".d.ts")), [], "src holds files outside a feature folder");
});

Then("the project depends on the library {string}", function (library: string) {
  const { dependencies } = JSON.parse(projectFile("package.json"));
  assert.ok(library in dependencies, `package.json: ${JSON.stringify(dependencies)}`);
  assert.ok(projectFiles(join(PROJECT, "src")).some((file) => readFileSync(file, "utf8").includes(` from "${library}`)), `src does not use ${library}`);
});

Then("the project's nix flake has a development shell and a package", function () {
  const flake = projectFile("flake.nix");
  for (const output of ["devShells = ", "packages = "]) {
    assert.ok(flake.includes(output), `flake.nix has no ${output}`);
  }
  assert.ok(existsSync(join(PROJECT, "flake.lock")), "the flake is not locked");
});

/** The unit tests are run with their coverage measured, and fail when it is not whole. */
Then("the project's unit tests need a coverage of {int}%", function (percent: number) {
  const config = projectFile("bunfig.toml");
  assert.match(config, /^\[test\]$/m);
  assert.match(config, /^coverage = true$/m);
  assert.match(config, new RegExp(`^coverageThreshold = ${(percent / 100).toFixed(1)}$`, "m"));
});

Then("every bdd of the project is a gherkin feature", function () {
  const files = projectFiles(join(PROJECT, "tests/bdd/features"));
  assert.ok(files.length > 0, "the project has no bdds");
  for (const file of files) {
    assert.equal(extname(file), ".feature", file);
    const parser = new Parser(new AstBuilder(IdGenerator.uuid()), new GherkinClassicTokenMatcher());
    assert.ok(parser.parse(readFileSync(file, "utf8")).feature, `${file} is not a gherkin feature`);
  }
});

// The lockfile.

/** The lockfile gg keeps in the project directory. */
function lockfile(w: World): Lockfile {
  return JSON.parse(readFileSync(join(dir(w), "specs.lock"), "utf8"));
}

/** The specHash the lockfile `lock` holds for an item. */
function specHash(lock: Lockfile | undefined, file: string, number: string): string {
  assert.ok(lock, "no lockfile remembered");
  const spec = lock.specs.find((spec) => spec.specFile === file && spec.specNumber === number);
  assert.ok(spec, `${file} ${number} is not in the lockfile: ${JSON.stringify(lock)}`);
  return spec.specHash;
}

/** The rows of a step's table, each as its cells joined with a space. */
function rows(table: DataTable): string[] {
  return table.raw().map((row) => row.join(" "));
}

Then("the lockfile locks the items:", function (this: World, table: DataTable) {
  const locked = lockfile(this).specs.map((spec) => `${spec.specFile} ${spec.specNumber}`);
  assert.deepEqual(locked, rows(table));
});

/** Checks the lockfile against the schema in specs/gg/state.md 2.1. */
Then("the lockfile matches the lockfile schema", function (this: World) {
  const lock = lockfile(this);
  assert.deepEqual(Object.keys(lock), ["specs"]);
  assert.ok(Array.isArray(lock.specs) && lock.specs.length > 0, "the lockfile holds no specs");
  for (const spec of lock.specs) {
    assert.deepEqual(Object.keys(spec).sort(), ["specFile", "specHash", "specNumber"]);
    assert.ok(Object.values(spec).every((value) => typeof value === "string"), JSON.stringify(spec));
  }
});

When("I remember the lockfile", function (this: World) {
  this.remembered = lockfile(this);
});

Then("the lockfile is as I remembered it", function (this: World) {
  assert.deepEqual(lockfile(this), this.remembered);
});

Then("the specHash of {string} item {string} has changed", function (this: World, file: string, number: string) {
  assert.notEqual(specHash(lockfile(this), file, number), specHash(this.remembered, file, number));
});

Then("the specHash of {string} item {string} has not changed", function (this: World, file: string, number: string) {
  assert.equal(specHash(lockfile(this), file, number), specHash(this.remembered, file, number));
});

/**
 * Runs the command the skill uses to find the specs that have drifted, in the scenario's
 * project directory, as claude runs it: the command is the one the skill names.
 */
When("the claude skill {string} looks for the specs that have drifted with {string}", async function (this: World, name: string, line: string) {
  skillMentions(name, `\n${line.replace("gg", "result/bin/gg")}\n`);
  await run(this, line);
});

/**
 * The rows of the table on stdout, after its head and without its summary, whose state
 * the skill lints: the states are the ones the skill names.
 */
function drifted(w: World): string[] {
  assert.equal(w.code, 0, `stderr: ${w.stderr}`);
  const found = w.stdout.split("\n").slice(1).map((line) => line.split(/\s+/).filter((cell) => cell !== ""));
  return found.filter((row) => row.length === 3 && ["added", "modified"].includes(row[2] as string)).map((row) => row.join(" "));
}

Then("the claude skill {string} lints the specs:", function (this: World, name: string, table: DataTable) {
  skillMentions(name, "The rows whose state is `added` or `modified` have drifted");
  assert.deepEqual(drifted(this), rows(table), `stdout: ${this.stdout}`);
});

Then("the claude skill {string} has no specs to lint", function (this: World, name: string) {
  skillMentions(name, "If no row is `added` or `modified`, nothing has drifted: output `[]` and stop.");
  assert.deepEqual(drifted(this), [], `stdout: ${this.stdout}`);
});

// What the specs ask of the project itself.

/** The extensions of files written in a scripting language, which the project's own, typescript, is not. */
const SCRIPTS = [".sh", ".bash", ".zsh", ".fish", ".py", ".rb", ".pl", ".js", ".mjs", ".cjs", ".lua", ".ps1"];

/**
 * A script is a file in a scripting language, or one that names its interpreter, or a
 * command line the package keeps to be run by name.
 */
Then("no file of the project is a script", function () {
  const files = projectFiles(PROJECT);
  assert.ok(files.length > 0, "the project has no files");
  for (const file of files) {
    assert.ok(!SCRIPTS.includes(extname(file)), `${file} is a script`);
    assert.ok(!readFileSync(file).subarray(0, 2).equals(Buffer.from("#!")), `${file} is a script`);
  }
  assert.equal(JSON.parse(projectFile("package.json")).scripts, undefined, "package.json keeps scripts");
});

/** The hooks claude is told to run, in the project's settings or a skill, as lines. */
function hookLines(): string[] {
  const files = projectFiles(join(PROJECT, ".claude")).filter((file) => ["settings.json", "SKILL.md"].includes(basename(file)));
  const lines = files.flatMap((file) => readFileSync(file, "utf8").split("\n"));
  return lines.filter((line) => line.trimStart().replace(/^"/, "").startsWith("command"));
}

Then("every claude hook of the project is run by gg", function () {
  const hooks = hookLines();
  assert.ok(hooks.length >= 2, `hooks: ${hooks}`);
  for (const hook of hooks) {
    const gg = '"${GG_BIN:-$CLAUDE_PROJECT_DIR/result/bin/gg}" hook ';
    assert.ok(hook.replaceAll('\\"', '"').includes(gg), `${hook} is not run by gg`);
  }
});

/** The project's claude skills, by name. */
function skills(): string[] {
  return readdirSync(join(PROJECT, ".claude/skills"));
}

/** The value of a field in the frontmatter of a skill. */
function frontmatterField(skill: string, field: string): string | undefined {
  const frontmatter = skill.startsWith("---\n") ? (skill.slice(4).split("\n---\n")[0] as string) : "";
  const line = frontmatter.split("\n").find((line) => line.startsWith(`${field}: `));
  return line?.slice(field.length + 2).trim();
}

function assertDescribed(skill: string, where: string): void {
  const description = frontmatterField(skill, "description") ?? "";
  assert.ok(description !== "" && [...description].length <= 1024, `${where}: invalid description`);
}

/**
 * Checks each skill against the specification at agentskills.io: a SKILL.md whose
 * frontmatter names the skill as its directory does and describes it.
 */
Then("every claude skill of the project has a name and a description in the agentskills.io format", function () {
  assert.ok(skills().length >= 2, `skills: ${skills()}`);
  for (const name of skills()) {
    const skill = skillFile(name);
    assert.equal(frontmatterField(skill, "name"), name);
    assert.match(name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(name.length <= 64, `${name}: invalid name`);
    assertDescribed(skill, name);
  }
});

/**
 * Checks each skill's evals against the format at agentskills.io: `evals/evals.json`
 * naming the skill, each eval with an id, a prompt, an expected output and assertions.
 */
Then("every claude skill of the project has evals in the agentskills.io format", function () {
  for (const name of skills()) {
    const path = `.claude/skills/${name}/evals/evals.json`;
    const { skill_name: skillName, evals } = JSON.parse(projectFile(path));
    assert.equal(skillName, name, path);
    assert.ok(Array.isArray(evals) && evals.length > 0, `${path}: no evals`);
    const ids = evals.map((each: { id: unknown }) => each.id);
    assert.ok(ids.every((id: unknown) => Number.isInteger(id)) && new Set(ids).size === ids.length, `${path}: ${ids}`);
    for (const each of evals) {
      for (const text of ["prompt", "expected_output"]) {
        assert.ok(typeof each[text] === "string" && each[text].trim() !== "", `${path}: ${JSON.stringify(each)}`);
      }
      const { assertions } = each;
      assert.ok(Array.isArray(assertions) && assertions.length > 0, `${path}: ${JSON.stringify(each)}`);
      assert.ok(assertions.every((assertion: unknown) => typeof assertion === "string"), `${path}: ${JSON.stringify(each)}`);
    }
  }
});

/**
 * Bounds the tokens each eval consumes: the eval itself, its skill's instructions and,
 * as the worst case of progressive disclosure, every other file of the skill. Tokens are
 * counted conservatively, as one per 3 characters, so the bound holds for any tokenizer.
 */
Then("every eval of the project's claude skills, with its skill and the files the skill links, is under {int} tokens", function (limit: number) {
  const tokens = (text: string): number => Math.ceil([...text].length / 3);
  for (const name of skills()) {
    const root = join(PROJECT, ".claude/skills", name);
    const details = projectFiles(root).map((file) => relative(root, file)).filter((file) => !file.startsWith("evals/"));
    const skill = details.reduce((sum, file) => sum + tokens(readFileSync(join(root, file), "utf8")), 0);
    const { evals } = JSON.parse(projectFile(`.claude/skills/${name}/evals/evals.json`));
    for (const each of evals) {
      const used = skill + tokens(JSON.stringify(each));
      assert.ok(used < limit, `${name} eval ${each.id}: ${used} tokens`);
    }
  }
});

/**
 * Checks each skill discloses progressively, as agentskills.io describes it: a SKILL.md
 * short enough to load whole, with the skill's other files linked from it to load on demand.
 */
Then("every claude skill of the project keeps its instructions short and links the files that hold its details", function () {
  for (const name of skills()) {
    const root = join(PROJECT, ".claude/skills", name);
    const skill = skillFile(name);
    assert.ok(skill.split("\n").length <= 500, `${name}: SKILL.md is longer than 500 lines`);
    // The evals test the skill; they are not part of its instructions.
    const details = projectFiles(root).map((file) => relative(root, file)).filter((file) => file !== "SKILL.md" && !file.startsWith("evals/"));
    for (const file of details) {
      assert.ok(skill.includes(file), `${name}: SKILL.md does not link ${file}`);
    }
  }
});

/**
 * Checks stdout against the specification at agentskills.io, as the project's own skills
 * are checked: frontmatter naming and describing the skill, then its instructions.
 */
Then("stdout is a skill called {string} in the agentskills.io format", function (this: World, name: string) {
  assert.equal(frontmatterField(this.stdout, "name"), name, `stdout: ${this.stdout}`);
  assertDescribed(this.stdout, "stdout");
  const body = this.stdout.split("\n---\n")[1] ?? "";
  assert.ok(body.includes(`# ${name}\n`), `the skill has no instructions: ${this.stdout}`);
});

/**
 * The commands gg's help lists: the first word of each line under "Commands:" that is
 * not the rest of the line before it, which is indented further.
 */
function listedCommands(help: string): string[] {
  const lines = (help.split("Commands:\n")[1] ?? "").split("\n");
  const end = lines.findIndex((line) => !line.startsWith("  "));
  const named = lines.slice(0, end < 0 ? lines.length : end).filter((line) => !line.startsWith("   "));
  return named.map((line) => line.trim().split(/\s+/)[0] as string);
}

Then("every command gg lists is a command of the skill {string} outputs", async function (this: World, line: string) {
  const commands = listedCommands(this.stderr);
  assert.ok(commands.length >= 4, `gg lists: ${commands}; stderr: ${this.stderr}`);
  await run(this, line);
  for (const command of commands.filter((command) => command !== "help")) {
    assert.ok(this.stdout.includes(`\n### \`gg ${command}`), `the skill has no command ${command}: ${this.stdout}`);
  }
});
