// The step definitions of the bdds. They drive the gg binary, built from src before the
// first scenario, from outside: commands run, output, exit codes and files produced.

import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative } from "node:path";

import { After, BeforeAll, type DataTable, Given, setDefaultTimeout, Then, When } from "@cucumber/cucumber";
import { AstBuilder, GherkinClassicTokenMatcher, Parser } from "@cucumber/gherkin";
import { IdGenerator } from "@cucumber/messages";

import { type Answers, type Block, type Model, type Reply, startModel } from "./support/model.ts";

/** The project the bdds are of. */
const PROJECT = join(import.meta.dirname, "../..");
/** Where the bdds keep the gg binary and the project directories of the scenarios. */
const TMP = mkdtempSync(join(tmpdir(), "gg-bdd-"));
/**
 * Where the scenarios' project directories are: in a gg project of their own, whose
 * .gg.yaml configures nothing, so that gg runs in each of them as it runs in a project.
 */
const PROJECTS = join(TMP, "projects");
mkdirSync(PROJECTS);
writeFileSync(join(PROJECTS, ".gg.yaml"), "# the gg project the scenarios' project directories are in\n");
/** Where the scenarios that run gg outside any gg project have their directories: in a git repository, as a project starts. */
const OUTSIDE = join(TMP, "outside");
mkdirSync(OUTSIDE);
/** Where the scenarios that run gg outside any git repository have their directories. */
const NO_GIT = join(TMP, "no-git");
// A gg project lives in a git repository: the scenarios' directories are in one, unless they are outside any.
for (const repository of [PROJECTS, OUTSIDE]) {
  const made = spawnSync("git", ["init", "-q"], { cwd: repository });
  assert.equal(made.status, 0, `git init failed: ${made.stderr}`);
}
/** The gg binary under test: the one named in the environment, or one built from src. */
const GG = process.env.GG_BIN ?? join(TMP, "gg");
const PROMPT = "Accept? (y/n/a) ";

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
    // gg's agent skill, written next to the binary as the nix build writes it.
    const env = { ...process.env, CRUST_INTERNAL_SNAPSHOT_PATH: join(TMP, "snapshot.json"), CRUST_INTERNAL_BUILD_OUT_DIR: TMP };
    const skill = await finish(spawn(GG, [], { cwd: TMP, env }));
    assert.equal(skill.code, 0, `failed to write gg's skill: ${skill.stdout}${skill.stderr}`);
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
  /** The lockfile as it was when the scenario remembered it. */
  remembered?: Lockfile;
  /** True when gg runs in a herdr terminal. */
  herdr?: boolean;
  /** True when gg runs in a terminal of its own, a tty, whose output the scenario keeps. */
  tty?: boolean;
  /** True when that terminal is a herdr-app terminal. */
  herdrApp?: boolean;
  /** True when gg runs interactively in that terminal: its stdin and stdout are the terminal, its stderr a file. */
  interactive?: boolean;
  /** What gg wrote to stdout in the scenario's first run of it. */
  first?: string;
  /** What the eval agent of gg test does on each prompt it is given: its replies, in turn. */
  evalAgent?: Record<string, Reply[]>;
  /** How many prompts the eval agent waits to be running at once before it replies. */
  evalsAtOnce?: number;
  /** The prompts the eval agent is running on, waiting for the others. */
  evalsWaiting?: { prompts: Set<string>; arrived: () => void; all: Promise<void> };
  /** The prompt the project's evals data gives each item, by its id. */
  evalsData?: Record<string, string>;
}

interface Lockfile {
  specs: { specFile: string; specPath?: string; specNumber: string; specHash: string }[];
}

After(async function (this: World) {
  this.release?.();
  stop(this.child);
  await this.model?.close();
});

/** Stops a gg the scenario started, and the terminal it runs in, with what else runs there. */
function stop(child: ChildProcess | undefined): void {
  if (child?.pid === undefined || child.exitCode !== null) {
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill();
  }
}

/** The scenario's own project directory, created on first use. */
function dir(w: World): string {
  if (w.dir === undefined) {
    w.dir = join(PROJECTS, `scenario-${scenarios++}`);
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

/** Quotes a word for the shell. */
function quoted(word: string): string {
  return `'${word.replaceAll("'", "'\\''")}'`;
}

/**
 * Starts `bin` with `args` in a terminal of its own, a pty `script` makes, keeping what is
 * written to the terminal in `log`, and its stdin, stdout and stderr in the files `io` names.
 */
function inTerminal(bin: string, args: string[], log: string, io: { stdin: string; stdout: string; stderr: string }, cwd: string, env: NodeJS.ProcessEnv): ChildProcess {
  const command = `exec ${[bin, ...args].map(quoted).join(" ")} <${quoted(io.stdin)} >${quoted(io.stdout)} 2>${quoted(io.stderr)}`;
  const argv = process.platform === "darwin" ? ["-q", log, "sh", "-c", command] : ["-q", "-e", "-c", command, log];
  return spawn("script", argv, { cwd, env, stdio: ["ignore", "ignore", "pipe"] });
}

/**
 * Starts `bin` with `args` interactively in a terminal of its own, a pty `script` makes: its
 * stdin and stdout are the terminal, what is written to it kept in `io.log`, and its stderr
 * goes to the file `io.stderr`, and its exit code, once it exits, to the file `io.code`.
 * What is written to the started process's stdin is typed on the terminal.
 */
function interactively(bin: string, args: string[], io: { log: string; stderr: string; code: string }, cwd: string, env: NodeJS.ProcessEnv): ChildProcess {
  const command = `${[bin, ...args].map(quoted).join(" ")} 2>${quoted(io.stderr)}; echo $? >${quoted(io.code)}`;
  const argv = process.platform === "darwin" ? ["-q", "-F", io.log, "sh", "-c", command] : ["-q", "-e", "-c", command, io.log];
  // script needs its stdin to be a pipe or a tty, not the socket a spawned process can be
  // given: the keys typed reach it through cat.
  const child = spawn("sh", ["-c", `cat | exec ${["script", ...argv].map(quoted).join(" ")}`], { cwd, env, stdio: ["pipe", "ignore", "pipe"], detached: true });
  child.stdin?.on("error", () => {});
  return child;
}

/** The files of the terminal gg runs in: what was written to it, and gg's stdin, stdout and stderr. */
function terminalFiles(w: World): { log: string; stdin: string; stdout: string; stderr: string; code: string } {
  const side = aside(w, "tty");
  return { log: join(side, "tty"), stdin: join(side, "stdin"), stdout: join(side, "stdout"), stderr: join(side, "stderr"), code: join(side, "code") };
}

/** Starts gg as the command line says, configured through its environment. */
function gg(w: World, line: string, env: Record<string, string> = {}, cwd = dir(w), input = ""): ChildProcess {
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
  // gg runs outside herdr unless the scenario says otherwise; either way, the herdr it
  // would call is a fake of the scenario that keeps its calls, so they can be read.
  configured.HERDR_ENV = w.herdr ? "1" : "";
  configured.HERDR_PANE_ID = "w1:p1";
  configured.HERDR_BIN_PATH = fakeHerdr(w);
  // gg runs outside a herdr-app terminal unless the scenario says otherwise.
  configured.HC_TERMINAL_ID = w.herdrApp ? "t1" : "";
  const environment = { ...process.env, ...configured, ...env };
  if (w.interactive) {
    return interactively(GG, args, terminalFiles(w), cwd, environment);
  }
  if (w.tty) {
    const files = terminalFiles(w);
    writeFileSync(files.stdin, input);
    return inTerminal(GG, args, files.log, files, cwd, environment);
  }
  return spawn(GG, args, { cwd, env: environment });
}

/** The file the scenario's fake herdr keeps the arguments of each of its calls in, one per line. */
function herdrCalls(w: World): string {
  return join(aside(w, "herdr"), "calls");
}

/** A herdr whose cli only keeps its calls in `herdrCalls`. */
function fakeHerdr(w: World): string {
  const bin = join(aside(w, "herdr"), "herdr");
  if (!existsSync(bin)) {
    writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${herdrCalls(w)}'\n`);
    chmodSync(bin, 0o755);
  }
  return bin;
}

async function run(w: World, line: string, input?: string, env?: Record<string, string>): Promise<void> {
  if (w.tty) {
    const ran = await finish(gg(w, line, env, dir(w), input ?? ""));
    const files = terminalFiles(w);
    const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
    assert.equal(ran.stderr, "", `script failed: ${ran.stderr}`);
    Object.assign(w, { stdout: read(files.stdout), stderr: read(files.stderr), code: ran.code });
    return;
  }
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
 * the tools the model calls: what follows them is its next reply. A reply also `ends` where
 * the table says so: what follows is its next reply, the one to the next request.
 */
function replies(w: World, table: DataTable): Block[][] {
  const found: Block[][] = [[]];
  for (const [action, cell = ""] of table.raw()) {
    if (action === "ends") {
      found.push([]);
      continue;
    }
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
  // The eval agent of gg test is answered as the scenario says it does, the rest as `answers` say.
  w.model = await startModel({ ...answers, answer: async (body) => (await evalAgentReply(w, body)) ?? answers.answer?.(body) });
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

/** The model says the text, all of it in one reply, and runs a command; it fails every request after that. */
Given("a model that says, then fails with {string}:", async function (this: World, error: string, text: string) {
  const reply: Block[] = [{ type: "text", text: docstring(text) }, { type: "tool", name: "bash", input: { command: "true" } }];
  await fakeModel(this, { replies: [reply], error, after: 1 });
});

/** The model fails the first request it is asked, then does what the table says. */
Given("a fake model that fails with {string} once, then in turn:", async function (this: World, error: string, table: DataTable) {
  await fakeModel(this, { replies: [[], ...replies(this, table)], error, failures: 1 });
});

/** The model's plan output: what it says, in one reply, when it is asked to plan. */
async function fakeModelPlanOutput(this: World, output: string): Promise<void> {
  await fakeModel(this, { replies: [[{ type: "text", text: docstring(output) }]] });
}
Given("a fake model whose plan output is:", fakeModelPlanOutput);
When("the model's plan output will be:", fakeModelPlanOutput);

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

/** The model says the first text and calls a tool, then waits to be released before doing what the table says. */
Given("a fake model that says {string} then waits, then in turn:", async function (this: World, first: string, table: DataTable) {
  const released = new Promise<void>((resolve) => (this.release = resolve));
  const reply: Block[] = [{ type: "text", text: first }, { type: "tool", name: "bash", input: { command: "true" } }];
  await fakeModel(this, { replies: [reply, ...replies(this, table)], released });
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

/** The part of the generate skill's prompt, after the skill, in which gg says which tests to run. */
const TESTS_TO_RUN = "\n\n## Tests to run\n\n";

/**
 * Whether `prompt` asks to follow the skill: it is the skill's instructions, followed by
 * nothing but, for the generate skill, the section saying which tests to run.
 */
function followsSkill(prompt: string | undefined, name: string): boolean {
  const skill = skillInstructions(name);
  if (prompt === skill) {
    return true;
  }
  // After the skill, which tests to run, then, when items were removed, which to remove.
  const rest = prompt?.startsWith(`${skill}${TESTS_TO_RUN}`) ? prompt.slice(skill.length + TESTS_TO_RUN.length) : undefined;
  return rest !== undefined && !rest.replace("\n## Items to remove\n", "\n").includes("\n## ");
}

Then("the model was asked to follow the skill {string}", function (this: World, name: string) {
  const prompt = firstPrompt(this);
  assert.ok(followsSkill(prompt, name), `the model was not asked to follow the skill ${name}: ${JSON.stringify(prompt)}`);
});

/** The tests the generate skill was told to run, in the last request that asked it to follow the skill. */
function testsToRun(w: World): string {
  const prompts = (w.model?.requests ?? []).map((_, n) => promptOf(w, n + 1));
  const prompt = prompts.reverse().find((each) => followsSkill(each, "generate"));
  assert.ok(prompt !== undefined, "the model was not asked to follow the skill generate");
  const at = prompt.indexOf(TESTS_TO_RUN);
  assert.ok(at >= 0, `the model was not told which tests to run: ${JSON.stringify(prompt)}`);
  return prompt.slice(at + TESTS_TO_RUN.length).split(`\n\n${ITEMS_TO_REMOVE}\n`)[0] as string;
}

Then("the model was asked to run only the tests of the changed specs:", function (this: World, table: DataTable) {
  const told = testsToRun(this);
  assert.match(told, /^Only the tests of the changed specs, not the full regression suite/);
  assert.ok(told.endsWith(`The changed specs:\n\n${table.raw().map(([file]) => `- ${file}`).join("\n")}`), `the model was told: ${told}`);
});

/** The heading of the part of the generate skill's prompt that lists the removed items whose code it removes. */
const ITEMS_TO_REMOVE = "## Items to remove";

Then("the model was asked to remove the code of the removed items:", function (this: World, table: DataTable) {
  const prompts = (this.model?.requests ?? []).map((_, n) => promptOf(this, n + 1));
  const prompt = prompts.reverse().find((each) => followsSkill(each, "generate")) ?? "";
  const at = prompt.indexOf(`\n\n${ITEMS_TO_REMOVE}\n`);
  assert.ok(at >= 0, `the model was not told which items to remove: ${JSON.stringify(prompt)}`);
  const listed = table.raw().map(([id, file, number]) => `- ${id} (${file} ${number})`).join("\n");
  assert.ok(prompt.endsWith(`\n\n${listed}`), `the model was told: ${prompt.slice(at)}`);
});

Then("the model was asked to run the full regression suite", function (this: World) {
  assert.match(testsToRun(this), /^The full regression suite: run every test of every spec/);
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

Then("the model was asked, in its request {int}, to follow the skill {string}", function (this: World, n: number, name: string) {
  const prompt = promptOf(this, n);
  assert.ok(followsSkill(prompt, name), `the model was not asked, in its request ${n}, to follow the skill ${name}: ${JSON.stringify(prompt)}`);
});

/** The skill's instructions, then each spec to cover with the bdd to write for it, as the table lists them. */
Then("the model was asked, in its request {int}, to follow the skill {string} for the specs:", function (this: World, n: number, name: string, table: DataTable) {
  const listed = table.raw().map(([spec, bdd]) => `- ${spec} -> ${bdd}`).join("\n");
  assert.equal(promptOf(this, n), `${skillInstructions(name)}\n\n## Specs to cover\n\n${listed}`);
});

/** The bdd skill is asked to bring the scenarios of each item listed, by its spec, number and state, in step with it. spec: cli-plan-plan-1.22 */
Then("the model was asked, in its request {int}, to follow the skill {string} for the scenarios of:", function (this: World, n: number, name: string, table: DataTable) {
  const listed = table
    .raw()
    .map(([spec = "", number = "", state = ""]) => {
      const path = spec.replace(/^specs\//, "").replace(/\.md$/, "");
      return `- ${spec} ${number} (${state}) -> tests/bdd/features/${path}.feature @${path.split("/").join("-")}-${number}`;
    })
    .join("\n");
  assert.equal(promptOf(this, n), `${skillInstructions(name)}\n\n## Scenarios to update\n\n${listed}`);
});

Then("the model was never asked to follow the skill {string}", function (this: World, name: string) {
  const asked = (this.model?.requests ?? []).map((_, n) => promptOf(this, n + 1));
  assert.ok(!asked.some((prompt) => followsSkill(prompt, name)), `the model was asked to follow the skill ${name}`);
});

/**
 * The skill's instructions, then the files of the skill they link to, as they are: among
 * them `file`, its link then its content in a code fence.
 */
Then("the model was asked to follow the skill {string} with its file {string}", function (this: World, name: string, file: string) {
  const content = projectFile(join(skillDir(name), file)).trim();
  const language = extname(file) === ".json" ? "json" : "";
  assert.ok(skillInstructions(name).includes(`](${file})`), `the skill ${name} does not link ${file}`);
  const prompt = firstPrompt(this);
  assert.ok(prompt.startsWith(`${skillInstructions(name)}\n\n[`), "the model was not asked to follow the skill's instructions first");
  assert.ok(prompt.includes(`\n\n[${file}](${file}):\n\n\`\`\`${language}\n${content}\n\`\`\``), `the model was not given ${file}`);
});

/** As the model was asked first: the skill's instructions, then the files of the skill they link to, in its request `n` (from 1). */
Then("the model was asked, in its request {int}, to follow the skill {string} with its file {string}", function (this: World, n: number, name: string, file: string) {
  const prompt = promptOf(this, n) ?? "";
  assert.ok(prompt.startsWith(`${skillInstructions(name)}\n\n[`), `the model was not asked, in its request ${n}, to follow the skill ${name}`);
  assert.ok(prompt.includes(`\n\n[${file}](${file}):\n\n`), `the model was not given ${file} in its request ${n}`);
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

/**
 * What the agent told the model, after the model's first reply: its tools' results. A grader
 * of gg test is told the eval and its run in its first request, so all its requests count.
 */
function toldModel(w: World): string {
  const requests = w.model?.requests ?? [];
  return requests.filter((body, at) => at > 0 || body.includes("Grade an eval of the project")).join("\n");
}

Then("the model was told {string}", function (this: World, expected: string) {
  const told = toldModel(this);
  assert.ok(told.includes(expected), `the model was not told ${expected}: ${told}`);
});

Then("the model was not told {string}", function (this: World, unexpected: string) {
  const told = toldModel(this);
  assert.ok(!told.includes(unexpected), `the model was told ${unexpected}: ${told}`);
});

Then("the model was asked {int} time(s)", function (this: World, times: number) {
  assert.equal(this.model?.requests.length, times);
});

/** How the model was asked to think, in its first request: as the anthropic messages api takes it. */
function thinkingAsked(w: World): { type?: string; budget_tokens?: number } | undefined {
  return (firstRequest(w) as { thinking?: { type?: string; budget_tokens?: number } }).thinking;
}

Then("the model was asked to think with a budget of {int} tokens", function (this: World, budget: number) {
  const thinking = thinkingAsked(this);
  assert.equal(thinking?.type, "enabled", `the model was not asked to think: ${JSON.stringify(thinking)}`);
  assert.equal(thinking?.budget_tokens, budget);
});

Then("the model was asked not to think", function (this: World) {
  const thinking = thinkingAsked(this);
  assert.ok(thinking === undefined || thinking.type === "disabled", `the model was asked to think: ${JSON.stringify(thinking)}`);
});

Then("the model was not asked", function (this: World) {
  assert.equal(this.model?.requests.length, 0);
});

// herdr, which shows each agent with its status: an agent reports its state with herdr's
// cli, `pane report-agent`, in the pane herdr runs it in, and herdr shows an agent that went
// idle after working as done.

Given("gg runs in a herdr terminal", function (this: World) {
  this.herdr = true;
});

/** The statuses gg reported to herdr, as the agent gg in its own pane, in the order it reported them. */
function herdrStatuses(w: World): string[] {
  const calls = herdrCalls(w);
  const lines = existsSync(calls) ? readFileSync(calls, "utf8").split("\n").filter((line) => line !== "") : [];
  let seq = 0;
  return lines.map((line) => {
    const report = /^pane report-agent w1:p1 --source gg --agent gg --state (\S+) --seq (\d+)$/.exec(line);
    assert.ok(report, `gg called herdr with ${JSON.stringify(line)}`);
    const [, state = "", number = "0"] = report;
    assert.ok(Number(number) > seq, `gg numbered a report ${number} after ${seq}`);
    seq = Number(number);
    return state === "idle" ? "done" : state === "blocked" ? "needs input" : state;
  });
}

Then("herdr was told gg is {string}, then {string}", function (this: World, first: string, then: string) {
  assert.deepEqual(herdrStatuses(this), [first, then]);
});

Then("herdr was told gg is, in turn:", function (this: World, table: DataTable) {
  assert.deepEqual(herdrStatuses(this), table.raw().map(([status]) => status));
});

// herdr-app, whose terminals show the status a program reports with OSC 7501, the program
// status protocol, written to its terminal: `ESC ] 7501 ; state=<state>:app=<app> ESC \`.

Given("gg runs in a herdr-app terminal", function (this: World) {
  this.tty = true;
  this.herdrApp = true;
});

Given("gg runs in a terminal that is not herdr-app's", function (this: World) {
  this.tty = true;
});

Given("gg runs interactively in a herdr-app terminal", function (this: World) {
  Object.assign(this, { tty: true, herdrApp: true, interactive: true });
});

Given("gg runs interactively in a terminal that is not herdr-app's", function (this: World) {
  Object.assign(this, { tty: true, interactive: true });
});

/** What the gg running interactively has written so far: to the terminal, as stdout, and to its stderr. */
function interactiveOutput(w: World): void {
  const files = terminalFiles(w);
  const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
  Object.assign(w, { stdout: read(files.log), stderr: read(files.stderr) });
}

/** The exit code of the gg started interactively, once it has exited. */
function interactiveCode(w: World): number | undefined {
  const file = terminalFiles(w).code;
  return existsSync(file) && readFileSync(file, "utf8").endsWith("\n") ? Number(readFileSync(file, "utf8")) : undefined;
}

/** Waits for the gg started interactively to ask for a key on stderr, and checks it then still waits. */
Then("gg asks on stderr {string} and waits for a key", async function (this: World, asked: string) {
  const shown = await until(30_000, () => {
    interactiveOutput(this);
    return this.stderr.includes(asked);
  });
  assert.ok(shown, `gg did not ask ${JSON.stringify(asked)}: stderr so far: ${JSON.stringify(this.stderr)}`);
  await until(500, () => false);
  assert.equal(interactiveCode(this), undefined, "gg exited without waiting for a key");
});

/** Waits for the gg started interactively to exit, without anything more typed. */
Then("gg exits with code {int}", async function (this: World, code: number) {
  assert.ok(this.child, "gg was not started");
  assert.ok(await until(30_000, () => interactiveCode(this) !== undefined), "gg is still running");
  stop(this.child);
  this.child = undefined;
  this.code = interactiveCode(this) as number;
  interactiveOutput(this);
  assert.equal(this.code, code, `stderr: ${this.stderr}`);
});

/** The OSC 7501 reports written to the terminal gg ran in, each as its pairs, e.g. `state=working:app=gg`. */
function terminalReports(w: World): string[] {
  const log = terminalFiles(w).log;
  const written = existsSync(log) ? readFileSync(log, "utf8") : "";
  return [...written.matchAll(/\x1b\]7501;([^\x07\x1b]*)(?:\x07|\x1b\\)/g)].map((report) => report[1] as string);
}

Then("gg reported to its terminal {string}, then {string}", function (this: World, first: string, then: string) {
  assert.deepEqual(terminalReports(this), [first, then]);
});

Then("gg reported to its terminal, in turn:", function (this: World, table: DataTable) {
  assert.deepEqual(terminalReports(this), table.raw().map(([report]) => report));
});

Then("gg reported nothing to its terminal", function (this: World) {
  assert.deepEqual(terminalReports(this), []);
});

Then("neither stdout nor stderr holds an OSC 7501 report", function (this: World) {
  for (const [name, text] of [["stdout", this.stdout], ["stderr", this.stderr]]) {
    assert.ok(!(text ?? "").includes("7501"), `${name} holds an OSC 7501 report: ${JSON.stringify(text)}`);
  }
});

Then("herdr was told nothing", function (this: World) {
  assert.ok(!existsSync(herdrCalls(this)), "gg called herdr");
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

/** The .gg.yaml files in `dir` and its parents. */
function configsAbove(dir: string): string[] {
  const found = existsSync(join(dir, ".gg.yaml")) ? [join(dir, ".gg.yaml")] : [];
  return dirname(dir) === dir ? found : [...found, ...configsAbove(dirname(dir))];
}

/** The scenario's project directory is created new and empty, with no .gg.yaml in it or its parents. */
Given("a new directory outside any gg project that I navigate into", function (this: World) {
  assert.equal(this.dir, undefined, "the scenario already has a directory");
  this.dir = join(OUTSIDE, `scenario-${scenarios++}`);
  mkdirSync(this.dir, { recursive: true });
  assert.deepEqual(configsAbove(this.dir), [], "the directory is in a gg project");
});

/** The .git directories in `dir` and its parents. */
function repositoriesAbove(dir: string): string[] {
  const found = existsSync(join(dir, ".git")) ? [join(dir, ".git")] : [];
  return dirname(dir) === dir ? found : [...found, ...repositoriesAbove(dirname(dir))];
}

/** The scenario's project directory is created new and empty, with no git repository in it or its parents. */
Given("a new directory outside any git repository that I navigate into", function (this: World) {
  assert.equal(this.dir, undefined, "the scenario already has a directory");
  this.dir = join(NO_GIT, `scenario-${scenarios++}`);
  mkdirSync(this.dir, { recursive: true });
  assert.deepEqual(repositoriesAbove(this.dir), [], "the directory is in a git repository");
});

/** Runs gg in a directory under the scenario's project directory, created first. */
async function runUnder(w: World, line: string, under: string, env: Record<string, string> = {}): Promise<void> {
  const cwd = join(dir(w), under);
  mkdirSync(cwd, { recursive: true });
  const { stdout, stderr, code } = await finish(gg(w, line, env, cwd));
  Object.assign(w, { stdout, stderr, code });
}

When("I run {string} in the directory {string}", async function (this: World, line: string, under: string) {
  await runUnder(this, line, under);
});

When("I run {string} in the directory {string} with {string} set to {string}", async function (this: World, line: string, under: string, name: string, value: string) {
  await runUnder(this, line, under, { [name]: value });
});

function fileContaining(this: World, path: string, content: string): void {
  const file = join(dir(this), path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, docstring(content));
}
Given("a file {string} containing:", fileContaining);
When("the file {string} is changed to:", fileContaining);
When("the file {string} is deleted", function (this: World, path: string) {
  rmSync(join(dir(this), path));
});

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

/** Starts gg, configured through its environment with `env` as well, keeping what it writes as it writes it. */
function start(w: World, line: string, env: Record<string, string> = {}): void {
  const child = (w.child = gg(w, line, env));
  Object.assign(w, { stdout: "", stderr: "" });
  child.stdout?.on("data", (chunk) => (w.stdout += chunk));
  child.stderr?.on("data", (chunk) => (w.stderr += chunk));
  w.closed = new Promise((resolve) => child.on("close", resolve));
}

When("I start {string}", function (this: World, line: string) {
  start(this, line);
});

When("I start {string} with {string} set to {string}", function (this: World, line: string, name: string, value: string) {
  start(this, line, { [name]: value });
});

When("{int} seconds pass", async function (this: World, seconds: number) {
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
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
  this.child.stdin.write(keys.replace(/\\x([0-9a-f]{2})/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16))));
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

/** Runs `line` in the project directory, and checks the stdout of the run before ends with its stdout. */
Then("stdout ends with the output of {string}", async function (this: World, line: string) {
  const listed = await finish(gg(this, line, {}));
  assert.equal(listed.code, 0, `${line}: ${listed.stderr}`);
  assert.ok(this.stdout.endsWith(listed.stdout), `stdout: ${JSON.stringify(this.stdout)}\n${line}: ${JSON.stringify(listed.stdout)}`);
});

Then("stderr ends the line it ends with", function (this: World) {
  assert.ok(this.stderr.endsWith("\n"), `stderr: ${JSON.stringify(this.stderr)}`);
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

Then("I was prompted with {string} {int} time(s)", function (this: World, prompt: string, times: number) {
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

/** The top level keys a yaml file sets: the lines that start with a key and a colon. Its comments set none. */
Then("the file {string} sets only the keys:", function (this: World, path: string, table: DataTable) {
  const lines = readFileSync(join(dir(this), path), "utf8").split("\n");
  const keys = lines.flatMap((line) => /^([^\s#:][^:]*):(?:\s|$)/.exec(line)?.[1] ?? []);
  const other = lines.filter((line) => line.trim() !== "" && !line.trimStart().startsWith("#") && !/^([^\s#:][^:]*):(?:\s|$)/.test(line));
  assert.deepEqual(other, [], `${path} holds lines that are neither keys nor comments`);
  assert.deepEqual(keys.sort(), table.raw().map(([key]) => key).sort());
});

/** What the comments of a yaml file say: each line, or rest of a line, from a `#`. */
Then("the comments of the file {string} mention {string}", function (this: World, path: string, expected: string) {
  const comments = readFileSync(join(dir(this), path), "utf8").split("\n").flatMap((line) => (/(?:^|\s)#(.*)$/.exec(line)?.[1] ?? []));
  assert.ok(comments.some((comment) => comment.includes(expected)), `the comments of ${path}: ${JSON.stringify(comments)}`);
});

/** A process, such as a test the agent started in the background, that wrote its id to a file of the project. */
Then("the process whose id is in the file {string} is not running", function (this: World, path: string) {
  const pid = Number(readFileSync(join(dir(this), path), "utf8").trim());
  assert.ok(pid > 0, `${path} holds no process id`);
  assert.throws(() => process.kill(pid, 0), `the process ${pid} is still running`);
});

Then("the file {string} does not exist", function (this: World, path: string) {
  assert.ok(!existsSync(join(dir(this), path)), `${path} exists`);
});

Then("the file {string} does not mention {string}", function (this: World, path: string, unexpected: string) {
  const content = readFileSync(join(dir(this), path), "utf8");
  assert.ok(!content.includes(unexpected), `${path}: ${content}`);
});

Then("the file {string} mentions {string}", function (this: World, path: string, expected: string) {
  const content = readFileSync(join(dir(this), path), "utf8");
  assert.ok(content.includes(expected), `${path}: ${content}`);
});

Then("the file {string} contains:", function (this: World, path: string, expected: string) {
  assert.equal(readFileSync(join(dir(this), path), "utf8"), docstring(expected));
});

/** A file gg creates is a template of the specs, as the specs hold it now. */
Then("the file {string} is the template {string}", function (this: World, path: string, template: string) {
  assert.equal(readFileSync(join(dir(this), path), "utf8"), projectFile(template));
});

/** A file gg creates is a template of the specs, with each of its placeholders filled in. */
Then("the file {string} is the template {string} with {string} as {string}", function (this: World, path: string, template: string, placeholder: string, value: string) {
  const content = projectFile(template);
  assert.ok(content.includes(placeholder), `${template} has no ${placeholder}`);
  assert.equal(readFileSync(join(dir(this), path), "utf8"), content.replaceAll(placeholder, value));
});

/** The files of the scenario's project directory, relative to it. */
function filesOf(root: string, under = ""): string[] {
  return readdirSync(join(root, under)).flatMap((name) => {
    const path = join(under, name);
    return lstatSync(join(root, path)).isDirectory() ? filesOf(root, path) : [path];
  });
}

Then("the project directory holds only the file {string}", function (this: World, path: string) {
  assert.deepEqual(filesOf(dir(this)), [path]);
});

Then("the project directory holds no files", function (this: World) {
  assert.deepEqual(filesOf(dir(this)), []);
});

Then("the project directory holds only the files:", function (this: World, table: DataTable) {
  assert.deepEqual(filesOf(dir(this)).sort(), table.raw().map(([path]) => path).sort());
});

/**
 * A feature spec in the format of the feature template: titled `# <name>`, then a one line
 * summary, then the template's numbered sections in its order, leaving out only those the
 * template has as optional, each holding numbered items of its own section.
 */
Then("the file {string} is the feature {string} in the format of the template {string}", function (this: World, path: string, name: string, template: string) {
  const [title, blank, summary, ...rest] = readFileSync(join(dir(this), path), "utf8").replace(/\n$/, "").split("\n");
  assert.equal(title, `# ${name}`);
  assert.equal(blank, "");
  assert.ok(summary && !summary.startsWith("#") && !summary.startsWith("-"), `the summary is ${JSON.stringify(summary)}`);
  const sections = projectFile(template).split("\n").filter((line) => line.startsWith("## "));
  const headings = rest.filter((line) => line.startsWith("## "));
  assert.deepEqual(headings, sections.slice(0, headings.length), `the sections are ${JSON.stringify(headings)}`);
  assert.ok(headings.length >= 2, "the spec has no requirements and evals");
  let section = "";
  for (const line of rest.filter((line) => line !== "")) {
    if (line.startsWith("## ")) {
      section = (/^## (\d+)\. /.exec(line) ?? [])[1] ?? "";
      continue;
    }
    assert.match(line, new RegExp(`^- ${section}\\.\\d+ \\S`), `${line} is not an item of section ${section}`);
  }
});

Then("the file {string} has at most {int} numbered items", function (this: World, path: string, most: number) {
  const items = readFileSync(join(dir(this), path), "utf8").split("\n").filter((line) => /^\s*- \d+(\.\d+)+ /.test(line));
  assert.ok(items.length <= most, `${path} has ${items.length} items`);
});

// The project's skills and their hooks. Each skill is gg's own, so it lives in src, in the
// folder of the feature that runs it: `src/<feature>/skill/`.

/** The directory of the project's skill called `name`, relative to the project. */
function skillDir(name: string): string {
  return join("src", name, "skill");
}

function skillFile(name: string): string {
  return projectFile(join(skillDir(name), "SKILL.md"));
}

Then("the project has a skill called {string}", function (name: string) {
  assert.ok(skillFile(name).includes(`name: ${name}\n`), `the skill ${name} is not named`);
});

/** The project's files under `root`, leaving out what git does, the gg skill gg installs in .agents and what builds leave behind. */
function projectFiles(root: string): string[] {
  const skipped = [".git", ".agents", "target", "result", "node_modules", "coverage", "tmp"];
  return readdirSync(root).flatMap((name) => {
    const path = join(root, name);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink() || skipped.includes(name)) {
      return [];
    }
    return stat.isDirectory() ? projectFiles(path) : [path];
  });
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
When("the skill {string} outputs:", async function (this: World, name: string, output: string) {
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

Then("the skill {string} has the step {string} before the step {string}", function (name: string, first: string, second: string) {
  const skill = skillFile(name);
  assert.ok(stepPosition(skill, first) < stepPosition(skill, second));
});

Then("the skill {string} has the file {string}, which is the template {string}", function (name: string, file: string, template: string) {
  assert.equal(projectFile(join(skillDir(name), file)), projectFile(template));
});

/** The skill's json schema of its output allows its items the property, as text, without requiring it. */
Then("the skill {string} has the file {string}, which allows {string}", function (name: string, file: string, property: string) {
  const schema = JSON.parse(projectFile(join(skillDir(name), file))) as { items: { properties: Record<string, { type: string }>; required: string[] } };
  assert.equal(schema.items.properties[property]?.type, "string", `${file} does not allow ${property}`);
  assert.ok(!schema.items.required.includes(property), `${file} requires ${property}`);
});

function skillMentions(name: string, text: string): void {
  assert.ok(skillFile(name).includes(text), `the skill ${name} does not mention ${JSON.stringify(text)}`);
}
Then("the skill {string} mentions {string}", skillMentions);

Then("the skill {string} does not mention {string}", function (name: string, text: string) {
  assert.ok(!skillFile(name).includes(text), `the skill ${name} mentions ${JSON.stringify(text)}`);
});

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

// The eval harness, `src/test/evals.ts`, which runs the evals of the specs' `evals` sections.
// The bdds check it, and run the evals that need no real model.

const HARNESS = "src/test/evals.ts";

function harness(): string {
  return projectFile(HARNESS);
}

function harnessMentions(text: string): void {
  assert.ok(harness().includes(text), `the eval harness does not mention ${JSON.stringify(text)}`);
}

interface Eval {
  id: string;
  description: string;
  stubbed?: boolean;
  run(gg: string): Promise<void>;
}

/** Imports the harness; importing it runs no eval. */
async function harnessModule(): Promise<{
  EVALS: Eval[];
  checkApplyOutput(stdout: string): void;
  checkApplyFailureOutput(stdout: string): void;
  checkPlanOutput(stdout: string): void;
  checkTestOutput(stdout: string): void;
  useModel(env: Record<string, string> | undefined): void;
}> {
  return import(join(PROJECT, HARNESS));
}

async function harnessEval(id: string): Promise<Eval> {
  const found = (await harnessModule()).EVALS.find((each) => each.id === id);
  assert.ok(found, `the eval harness has no eval ${id}`);
  return found;
}

/** The harness says why an eval failed on stderr, as `<eval number>: <why>`, which gg test reports. */
Then("the eval harness says why an eval failed, after its number", function () {
  harnessMentions("console.error(`${each.id}: ");
});

Then("the eval harness has the eval {string} {string}", async function (id: string, description: string) {
  assert.equal((await harnessEval(id)).description, description);
});

/** The harness reads the template from the spec, so it checks against the template as it is. */
Then("the eval harness marks the eval {string} stubbed", async function (id: string) {
  assert.equal((await harnessEval(id)).stubbed, true);
});

Then("the eval harness does not mark the eval {string} stubbed", async function (id: string) {
  assert.notEqual((await harnessEval(id)).stubbed, true);
});

Then("the eval harness checks gg {word} output against {string}", function (_command: string, path: string) {
  assert.ok(existsSync(join(PROJECT, path)), `${path} does not exist`);
  harnessMentions(`template(${JSON.stringify(path)})`);
});

Then("the eval harness runs {string} with {string}", function (command: string, args: string) {
  harnessMentions(`run(${JSON.stringify(command)}, ${JSON.stringify(args.split(" "))}`);
});

Then("the eval harness runs {string} with arguments starting {string}", function (command: string, args: string) {
  harnessMentions(`run(${JSON.stringify(command)}, [${args.split(" ").map((arg) => JSON.stringify(arg)).join(", ")}`);
});

Then("the eval harness runs gg with the arguments {string}", function (args: string) {
  harnessMentions(`gg([${args.split(" ").map((arg) => JSON.stringify(arg)).join(", ")}]`);
});

Then("the eval harness accepts as gg apply output:", async function (output: string) {
  (await harnessModule()).checkApplyOutput(docstring(output));
});

Then("the eval harness rejects as gg apply output {string}", async function (output: string) {
  const { checkApplyOutput } = await harnessModule();
  assert.throws(() => checkApplyOutput(`${output.replaceAll("\\n", "\n")}\n`));
});

Then("the eval harness accepts as gg apply failure output:", async function (output: string) {
  (await harnessModule()).checkApplyFailureOutput(docstring(output));
});

Then("the eval harness rejects as gg apply failure output {string}", async function (output: string) {
  const { checkApplyFailureOutput } = await harnessModule();
  assert.throws(() => checkApplyFailureOutput(`${output.replaceAll("\\n", "\n")}\n`));
});

Then("the eval harness accepts as gg plan output:", async function (output: string) {
  // The docstring loses the blank line gg's output starts with.
  (await harnessModule()).checkPlanOutput(`\n${docstring(output)}`);
});

Then("the eval harness rejects as gg plan output {string}", async function (output: string) {
  const { checkPlanOutput } = await harnessModule();
  assert.throws(() => checkPlanOutput(`${output.replaceAll("\\n", "\n")}\n`));
});

Then("the eval harness accepts as gg test output:", async function (output: string) {
  // The docstring loses the blank line gg's output starts with.
  (await harnessModule()).checkTestOutput(`\n${docstring(output)}`);
});

Then("the eval harness rejects as gg test output {string}", async function (output: string) {
  const { checkTestOutput } = await harnessModule();
  assert.throws(() => checkTestOutput(`${output.replaceAll("\\n", "\n")}\n`));
});

Then("the eval harness, given the spec {string}, runs only the evals:", async function (spec: string, table: DataTable) {
  const { selected } = (await harnessModule()) as unknown as { selected(args: string[]): Eval[] };
  assert.deepEqual(selected(["--spec", spec]).map((each) => each.id), table.raw().map(([id]) => id));
});

Then("the eval harness, given the spec {string}, runs no evals", async function (spec: string) {
  const { selected } = (await harnessModule()) as unknown as { selected(args: string[]): Eval[] };
  assert.deepEqual(selected(["--spec", spec]), []);
});

Then("the eval harness, given no spec, runs every eval", async function () {
  const module = await harnessModule();
  const { selected } = module as unknown as { selected(args: string[]): Eval[] };
  assert.deepEqual(selected([]), module.EVALS);
});

/** Runs the eval, against the gg binary the bdds test: it fails by throwing. */
Then("the eval harness's eval {string} passes with the gg under test", async function (id: string) {
  await (await harnessEval(id)).run(GG);
});

/** A gg that does nothing, and succeeds at it: an eval must not pass with it. */
function idleGg(): string {
  const bin = join(TMP, "idle-gg");
  writeFileSync(bin, "#!/bin/sh\nexit 0\n");
  chmodSync(bin, 0o755);
  return bin;
}

Then("the eval harness's eval {string} fails with a gg that does nothing", async function (id: string) {
  await assert.rejects((await harnessEval(id)).run(idleGg()));
});

/** Runs `body` with the environment the scenario runs gg with: its fake model, configured. */
async function withEnvironmentOf<T>(w: World, body: () => Promise<T>): Promise<T> {
  assert.ok(w.model, "no fake model");
  const harness = await harnessModule();
  harness.useModel({ PI_CODING_AGENT_DIR: aside(w, "pi"), GG_MODEL: "fake/fake" });
  try {
    return await body();
  } finally {
    harness.useModel(undefined);
  }
}

Then("the eval harness's eval {string} passes with the gg under test and the fake model", async function (this: World, id: string) {
  const found = await harnessEval(id);
  await withEnvironmentOf(this, () => found.run(GG));
});

Then("the eval harness's eval {string} fails with the gg under test and the fake model", async function (this: World, id: string) {
  const found = await harnessEval(id);
  await withEnvironmentOf(this, () => assert.rejects(found.run(GG)));
});

/** Runs the eval as a sub-make runs it: with what the make that runs the harness passes on. */
Then("the eval harness's eval {string} passes with the gg under test, when make runs the harness", async function (id: string) {
  const make = { MAKELEVEL: "1", MAKEFLAGS: "w" };
  const before = Object.fromEntries(Object.keys(make).map((name) => [name, process.env[name]]));
  Object.assign(process.env, make);
  try {
    await (await harnessEval(id)).run(GG);
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  }
});

// The suites `gg test` runs: unit tests, bdds and evals of a project of the scenario's own.

/**
 * Writes a project whose suites hold the tests the table names, each passing or failing:
 * a unit test by its name, a bdd scenario as `<feature file>: <name>` and an eval as
 * `<id> <text>`. An eval whose id names its spec, e.g. `gg-lint-2.1`, is an item of the
 * evals section of that spec, `specs/gg/lint.md`, run by the eval agent and graded by a fake model as the table says: an eval that `fails because
 * <reason>` is graded failed with that reason. An eval with a bare number, e.g. `2.1`, is one
 * of an eval harness of the project's own, `src/test/evals.ts`, which says why it fails on
 * stderr. A test whose fourth column is `stubbed` is marked stubbed where it is defined: a
 * scenario tagged `@stubbed`, an eval whose text ends ` # stubbed`. With `packages`, the
 * project has the packages of this project installed, cucumber and bun's types among them;
 * without, it has none.
 */
async function suitesProject(w: World, table: DataTable, packages: boolean): Promise<void> {
  const root = dir(w);
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  if (packages) {
    symlinkSync(join(PROJECT, "node_modules"), join(root, "node_modules"));
  }
  write("cucumber.json", JSON.stringify({ default: { paths: ["tests/bdd/features/**/*.feature"], import: ["tests/bdd/main.ts"], strict: true } }));
  write(
    "tests/bdd/main.ts",
    'import { existsSync } from "node:fs";\nimport { Given } from "@cucumber/cucumber";\nGiven("it passes", () => {});\nGiven("it fails", () => {\n  throw new Error("it fails");\n});\n' +
      'Given("it waits", { timeout: 60_000 }, async () => {\n  while (!existsSync("released")) await new Promise((done) => setTimeout(done, 50));\n});\n',
  );
  const units: string[] = [];
  const features = new Map<string, string[]>();
  const evals: [string, string, boolean, string][] = [];
  const specItems = new Map<string, string[]>();
  const grades = new Map<string, string>();
  for (const [suite = "", name = "", result = "", mark = ""] of table.raw()) {
    const passes = !result.startsWith("fails");
    const stubbed = mark === "stubbed";
    const why = result.replace(/^fails( because )?/, "");
    if (suite === "unit") {
      units.push(`test(${JSON.stringify(name)}, () => {\n  if (${!passes}) throw new Error("it fails");\n});\n`);
    } else if (suite === "bdd") {
      const [file = "", scenario = ""] = name.split(": ");
      features.set(file, [...(features.get(file) ?? []), `${stubbed ? "  @stubbed\n" : ""}  Scenario: ${scenario}\n    Given it ${result === "waits" ? "waits" : passes ? "passes" : "fails"}\n`]);
    } else if (suite === "evals") {
      const [id = "", ...description] = name.split(" ");
      const text = `${description.join(" ")}${stubbed ? " # stubbed" : ""}`;
      const item = /^(.+)-(\d+(?:\.\d+)*)$/.exec(id);
      if (item === null) {
        evals.push([id, text, passes, why]);
      } else {
        const file = `specs/${(item[1] as string).split("-").join("/")}.md`;
        specItems.set(file, [...(specItems.get(file) ?? []), `- ${item[2]} ${text}\n`]);
        grades.set(id, passes ? "passed" : `failed${why === "" ? "" : `: ${why}`}`);
      }
    }
  }
  if (units.length > 0) {
    write("tests/unit/a.test.ts", `import { test } from "bun:test";\n\n${units.join("\n")}`);
  }
  for (const [file, scenarios] of features) {
    write(file, `Feature: ${file}\n\n${scenarios.join("\n")}`);
  }
  for (const [file, items] of specItems) {
    const name = file.replace(/^specs\//, "").replace(/\.md$/, "").split("/").pop();
    write(file, `# ${name}\n\n## 2. evals\n${items.join("")}`);
  }
  if (specItems.size > 0) {
    await gradingModel(w, (asked) => grades.get(gradedId(asked)) ?? "failed: not an eval of the table");
  }
  if (evals.length > 0) {
    // The harness runs every eval, or, given `--spec <spec file>`, only those whose number starts with the spec's name.
    const harness = [
      `const evals = ${JSON.stringify(evals)};`,
      'const at = process.argv.indexOf("--spec");',
      'const name = at < 0 ? undefined : process.argv[at + 1].replace(/^specs\\//, "").replace(/\\.md$/, "").split("/").join("-");',
      "const run = evals.filter(([number]) => name === undefined || number.startsWith(`${name}-`));",
      'console.log([`1..${run.length}`, "EVAL  RESULT  DESCRIPTION", ...run.map(([number, description, passes]) => `${number}  ${passes ? "passed" : "failed"}  ${description}`)].join("\\n"));',
      'for (const [number, , passes, reason] of run) if (!passes && reason !== "") console.error(`${number}: ${reason}`);',
      "process.exit(run.every(([, , passes]) => passes) ? 0 : 1);",
    ];
    write("src/test/evals.ts", `${harness.join("\n")}\n`);
  }
}

/** The id of the eval a request of gg's grader is of: the `Eval: <id>` line of its prompt. */
function gradedId(body: string): string {
  return /Eval: ([^\s\\]+)/.exec(body)?.[1] ?? "";
}

/** A fake model that grades each eval as `verdictOf` says, from the request's body: `passed` or `failed: <why>`. */
async function gradingModel(w: World, verdictOf: (body: string) => string): Promise<void> {
  await fakeModel(w, { replies: [], answer: (body) => [{ type: "text", text: verdictOf(body) }] });
}

Given("a project whose suites hold:", async function (this: World, table: DataTable) {
  await suitesProject(this, table, true);
});

Given("a project with no packages installed whose suites hold:", async function (this: World, table: DataTable) {
  await suitesProject(this, table, false);
});

// The eval agent of gg test, an agent of the pi sdk it gives each eval prompt to, and the
// model that grades each eval: both ask the scenario's fake model, which answers the eval
// agent as the scenario says it does.

/** What a request of the eval agent asks: its prompt, the first message, and how many replies it was given so far. */
function evalAgentAsked(body: string): { prompt: string; turns: number } {
  const { messages = [] } = JSON.parse(body) as { messages?: { role: string; content: unknown }[] };
  const content = messages[0]?.content;
  const prompt = typeof content === "string" ? content : Array.isArray(content) ? content.map((block) => block?.text ?? "").join("") : "";
  return { prompt, turns: messages.filter((message) => message.role === "assistant").length };
}

/**
 * The reply of the eval agent to the request `body`, as the scenario says it does: none to a
 * request that is not of an eval prompt the scenario gives. Told to wait until it runs on
 * several prompts at once, its first reply waits up to 30 seconds for them, then says it used
 * more tokens than any eval may use, so that the eval fails.
 */
async function evalAgentReply(w: World, body: string): Promise<Reply | undefined> {
  const { prompt, turns } = evalAgentAsked(body);
  const replies = w.evalAgent?.[prompt];
  if (replies === undefined || prompt.startsWith("Grade an eval")) {
    return undefined;
  }
  const reply = replies[turns] ?? { blocks: [{ type: "text", text: "done" }] };
  const waiting = w.evalsWaiting;
  if (turns > 0 || waiting === undefined) {
    return reply;
  }
  waiting.prompts.add(prompt);
  waiting.arrived();
  const timedOut = await Promise.race([waiting.all.then(() => false), new Promise<boolean>((done) => setTimeout(() => done(true), 30_000))]);
  return timedOut ? { ...reply, tokens: 999_999_999 } : reply;
}

/** Has the eval agent answer `prompt` with `replies`, in turn. */
function evalAgentDoes(w: World, prompt: string, replies: Reply[]): void {
  w.evalAgent = { ...w.evalAgent, [prompt]: replies };
}

/** Starts a fake model, for the eval agent, when the scenario has none yet. */
async function withModel(w: World): Promise<void> {
  if (w.model === undefined) {
    await fakeModel(w, { replies: [] });
  }
}

Given("the eval agent replies to the prompt {string} with {string}", async function (this: World, prompt: string, reply: string) {
  evalAgentDoes(this, prompt, [{ blocks: [{ type: "text", text: reply }] }]);
  await withModel(this);
});

Given("the eval agent replies to the prompt {string} with {string}, using {int} tokens", async function (this: World, prompt: string, reply: string, tokens: number) {
  evalAgentDoes(this, prompt, [{ blocks: [{ type: "text", text: reply }], tokens }]);
  await withModel(this);
});

Given("the eval agent replies to the prompt {string} with {int} characters, then {string}", async function (this: World, prompt: string, before: number, reply: string) {
  evalAgentDoes(this, prompt, [{ blocks: [{ type: "text", text: `${"x".repeat(before)}\n${reply}` }] }]);
  await withModel(this);
});

/** The eval agent does on `prompt` what the table says, a row at a time, as the fake model does. */
Given("the eval agent, on the prompt {string}, in turn:", async function (this: World, prompt: string, table: DataTable) {
  evalAgentDoes(this, prompt, replies(this, table).map((blocks) => ({ blocks })));
  await withModel(this);
});

Given("the eval agent replies to each prompt only once it is running on {int} prompts at once", function (this: World, count: number) {
  let release = () => {};
  const all = new Promise<void>((done) => (release = done));
  const prompts = new Set<string>();
  this.evalsAtOnce = count;
  this.evalsWaiting = { prompts, all, arrived: () => (prompts.size >= count ? release() : undefined) };
});

/** The project's evals data, `tests/evals/evals.json`, giving `prompt` for the eval item `id`. */
Given("the project's evals data gives the prompt {string} for the item {string}", function (this: World, prompt: string, id: string) {
  this.evalsData = { ...this.evalsData, [id]: prompt };
  const evals = Object.entries(this.evalsData).map(([spec, given], at) => ({ id: at + 1, spec, prompt: given, expected_output: "", assertions: [] }));
  const file = join(dir(this), "tests/evals/evals.json");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ skill_name: "lint", evals }));
});

/** The prompts the eval agent was given: the first message of each of its first requests. */
function evalAgentPrompts(w: World): string[] {
  return (w.model?.requests ?? []).map(evalAgentAsked).filter((asked) => asked.turns === 0 && !asked.prompt.startsWith("Grade an eval")).map((asked) => asked.prompt);
}

Then("the eval agent was prompted with {string}", function (this: World, prompt: string) {
  assert.ok(evalAgentPrompts(this).includes(prompt), `the eval agent was prompted with: ${JSON.stringify(evalAgentPrompts(this))}\nstdout: ${this.stdout}\nstderr: ${this.stderr}`);
});

Then("the eval agent was not prompted with {string}", function (this: World, prompt: string) {
  assert.ok(!evalAgentPrompts(this).includes(prompt), `the eval agent was prompted with ${JSON.stringify(prompt)}`);
});

/**
 * A model that grades each eval as the table says: `passed`, or `failed` with, in a third
 * column, why. It knows the eval it grades by its text, the longest of the table's that
 * the request holds.
 */
Given("a fake model that grades each eval as:", async function (this: World, table: DataTable) {
  const grades = table.raw().sort(([a = ""], [b = ""]) => b.length - a.length);
  const answer = (body: string): Block[] => {
    const asked = JSON.stringify(JSON.parse(body).messages);
    const [, outcome = "passed", why = ""] = grades.find(([eval_ = ""]) => asked.includes(eval_)) ?? [];
    return [{ type: "text", text: outcome === "passed" ? "passed" : `failed${why === "" ? "" : `: ${why}`}` }];
  };
  await fakeModel(this, { replies: [], answer });
});

/** A model that grades an eval passed only when what it is told holds `evidence`, and failed otherwise. */
Given("a fake model that grades an eval passed only when it is told {string}", async function (this: World, evidence: string) {
  await gradingModel(this, (body) => (JSON.parse(body).messages as unknown[]).some((message) => JSON.stringify(message).includes(evidence)) ? "passed" : "failed: it was not told the evidence");
});

/** Sets the default profile of the project's cucumber config to run only the scenarios `tags` selects. */
Given("the project's cucumber config runs only the scenarios tagged {string}", function (this: World, tags: string) {
  const file = join(dir(this), "cucumber.json");
  const config = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ default: { ...config.default, tags } }));
});

/**
 * A project, with no packages, whose one scenario passes only when cucumber's hooks run,
 * its world is the project's own and its data tables are cucumber's.
 */
Given("a project with no packages installed whose step definitions use cucumber's hooks, world and data tables", function (this: World) {
  const root = dir(this);
  mkdirSync(join(root, "tests/bdd/features"), { recursive: true });
  writeFileSync(join(root, "cucumber.json"), JSON.stringify({ default: { paths: ["tests/bdd/features/**/*.feature"], import: ["tests/bdd/main.ts"], strict: true } }));
  writeFileSync(
    join(root, "tests/bdd/main.ts"),
    [
      'import { strict as assert } from "node:assert";',
      'import { Before, DataTable, Given, Then, World, setWorldConstructor, setDefaultTimeout } from "@cucumber/cucumber";',
      "class Counter extends World {\n  count = 0;\n}",
      "setWorldConstructor(Counter);",
      "setDefaultTimeout(10_000);",
      "Before(function (this: Counter) {\n  this.count = 1;\n});",
      'Given("these numbers:", function (this: Counter, table: DataTable) {\n  assert.ok(table instanceof DataTable);\n  this.count += table.raw().flat().map(Number).reduce((a, b) => a + b, 0);\n});',
      'Then("the count is {int}", function (this: Counter, count: number) {\n  assert.ok(this instanceof Counter);\n  assert.equal(this.count, count);\n});',
      "",
    ].join("\n"),
  );
  writeFileSync(join(root, "tests/bdd/features/count.feature"), "Feature: count\n\n  Scenario: counts\n    Given these numbers:\n      | 1 | 2 |\n    Then the count is 4\n");
});

/** A project, with no packages, whose unit tests in src pass only when run by bun's runtime, with bun:test's mocks. */
Given("a project with no packages installed whose unit tests use the bun runtime", function (this: World) {
  const root = dir(this);
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(
    join(root, "src/bun.test.ts"),
    [
      'import { expect, mock, test } from "bun:test";',
      'test("runs in bun", () => {\n  expect(typeof Bun.version).toBe("string");\n});',
      'test("mocks with bun:test", () => {\n  const called = mock(() => 1);\n  called();\n  expect(called).toHaveBeenCalledTimes(1);\n});',
      "",
    ].join("\n"),
  );
});

/** Removes the packages the project had installed, remembering what gg showed before. */
When("the project's packages are uninstalled", function (this: World) {
  this.first = this.stdout;
  rmSync(join(dir(this), "node_modules"), { force: true });
  assert.ok(!existsSync(join(dir(this), "node_modules")));
});

Then("stdout, after its progress lines, is the same as the first run's", function (this: World) {
  const after = (stdout: string) => stdout.split("\n").slice(progressLines(stdout).length + 1).join("\n");
  assert.ok(this.first !== undefined && after(this.first).includes("Test: "), `the first run showed: ${this.first}`);
  assert.equal(after(this.stdout), after(this.first), `stderr: ${this.stderr}`);
});

/**
 * Writes a project with one unit test, one bdd scenario and one eval, each of which makes
 * a temporary file, where programs make them, and a file in the project, notes the path of
 * its temporary file in the project's `temporary-files`, then passes or fails.
 */
Given("a project whose suites each create a temporary file, then {word}", async function (this: World, outcome: string) {
  await suitesMakingTemporaryFiles(this, outcome === "pass", false);
});

/** As above, but each suite makes its temporary file read-only, in a folder it makes read-only. */
Given("a project whose suites each create a read-only temporary file in a read-only folder, then {word}", async function (this: World, outcome: string) {
  await suitesMakingTemporaryFiles(this, outcome === "pass", true);
});

/**
 * The eval of such a project is an item of its specs, which the eval agent runs by making the
 * temporary file, graded as passing or failing.
 */
async function suitesMakingTemporaryFiles(w: World, passes: boolean, readOnly: boolean): Promise<void> {
  const root = dir(w);
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const make = (suite: string) =>
    `const made = mkdtempSync(join(tmpdir(), "made-by-${suite}-"));\n` +
    `writeFileSync(join(made, "file"), "temporary");\n` +
    (readOnly ? `chmodSync(join(made, "file"), 0o400);\nchmodSync(made, 0o500);\n` : "") +
    `appendFileSync(${JSON.stringify(join(root, "temporary-files"))}, made + "\\n");\n` +
    `writeFileSync(${JSON.stringify(join(root, `kept-${suite}`))}, "kept");\n`;
  const imports = 'import { appendFileSync, chmodSync, mkdtempSync, writeFileSync } from "node:fs";\nimport { tmpdir } from "node:os";\nimport { join } from "node:path";\n';
  symlinkSync(join(PROJECT, "node_modules"), join(root, "node_modules"));
  write("cucumber.json", JSON.stringify({ default: { paths: ["tests/bdd/features/**/*.feature"], import: ["tests/bdd/main.ts"], strict: true } }));
  write("tests/bdd/main.ts", `${imports}import { Given } from "@cucumber/cucumber";\nGiven("it makes a temporary file", () => {\n${make("bdd")}  if (${!passes}) throw new Error("it fails");\n});\n`);
  write("tests/bdd/features/a.feature", "Feature: a\n\n  Scenario: makes a temporary file\n    Given it makes a temporary file\n");
  write("tests/unit/a.test.ts", `${imports}import { test } from "bun:test";\ntest("makes a temporary file", () => {\n${make("unit")}  if (${!passes}) throw new Error("it fails");\n});\n`);
  write("specs/a.md", "# a\n\n## 2. evals\n- 2.1 makes a temporary file\n");
  const command =
    'made=$(mktemp -d "${TMPDIR:-/tmp}/made-by-evals-XXXXXX")\necho temporary > "$made/file"\n' +
    (readOnly ? 'chmod 400 "$made/file"\nchmod 500 "$made"\n' : "") +
    `echo "$made" >> ${quoted(join(root, "temporary-files"))}\necho kept > ${quoted(join(root, "kept-evals"))}\n`;
  evalAgentDoes(w, "makes a temporary file", [{ blocks: [{ type: "tool", name: "bash", input: { command } }] }, { blocks: [{ type: "text", text: "done" }] }]);
  await gradingModel(w, () => (passes ? "passed" : "failed: it fails"));
}

/** The temporary files the suites of the scenario's project noted they made. */
function temporaryFiles(w: World): string[] {
  const noted = join(dir(w), "temporary-files");
  return existsSync(noted) ? readFileSync(noted, "utf8").split("\n").filter((line) => line !== "") : [];
}

Then("the suites created {int} temporary file(s)", function (this: World, count: number) {
  const made = temporaryFiles(this);
  assert.equal(made.length, count, `the suites made: ${made.join(", ")}\nstdout: ${this.stdout}\nstderr: ${this.stderr}`);
  for (const path of made) {
    assert.ok(!path.startsWith(`${dir(this)}/`), `${path} was made in the project, not where temporary files are made`);
  }
});

Then("none of the temporary files the suites created exist", function (this: World) {
  const left = temporaryFiles(this).filter((path) => existsSync(path));
  assert.deepEqual(left, [], `gg test left the temporary files: ${left.join(", ")}`);
});

/**
 * gg test's progress lines, after the blank line its output starts with: each line of a suite,
 * and under it, what failed, each test's first line after `⎿`, the rest indented under it.
 */
function progressLines(stdout: string): string[] {
  const lines = stdout.split("\n");
  assert.equal(lines.shift(), "", `stdout does not start with a blank line: ${stdout}`);
  const end = lines.findIndex((line) => !/^(?:⏺ | {2}⎿ | {4}\S)/.test(line));
  return lines.slice(0, end);
}

Then("the progress lines on stdout, with each duration and token count as {string}, are:", function (this: World, placeholder: string, expected: string) {
  const lines = progressLines(this.stdout).map((line) => line.replace(/\((\d+(?:\.\d+)?)s(, \d+ tokens)?\)$/, (_, _seconds, tokens) => `(${placeholder}s${tokens === undefined ? "" : `, ${placeholder} tokens`})`));
  assert.equal(lines.join("\n"), docstring(expected).replace(/\n$/, ""), `stderr: ${this.stderr}`);
});

/** What gg test shows once its suites have run: after its progress lines, a blank line, which a docstring cannot hold. */
Then("stdout, after its progress lines, is:", function (this: World, expected: string) {
  const shown = progressLines(this.stdout).length;
  assert.equal(this.stdout.split("\n").slice(shown + 1).join("\n"), `\n${docstring(expected)}`, `stderr: ${this.stderr}`);
});

Then("stdout shows {string} while the bdds are still running", async function (this: World, expected: string) {
  await shows(this, "stdout", expected);
  assert.ok(!existsSync(join(dir(this), "released")), "the bdds were let finish");
  assert.ok(!this.stdout.includes("⏺ bdd    passed"), "the bdds have finished");
});

When("the bdds are allowed to finish", function (this: World) {
  writeFileSync(join(dir(this), "released"), "");
});

/** gg's output starts with a blank line, which a docstring cannot. */
Then("stdout, after the blank line it starts with, is:", function (this: World, expected: string) {
  assert.equal(this.stdout, `\n${docstring(expected)}`, `stderr: ${this.stderr}`);
});

/** The flake's default package is the typescript src, compiled into the binary it installs. */
Then("the project's nix build is of the typescript package {string}", function (name: string) {
  const flake = projectFile("flake.nix");
  // Build options, such as what the binary autoloads at runtime, may come between the entry and the output.
  assert.match(flake, new RegExp(`bun build --compile src/main\\.ts(?: --[\\w-]+)* --outfile ${name}\n`), "flake.nix does not compile the typescript src");
  assert.ok(flake.includes(`cp ${name} $out/bin/${name}`), `flake.nix does not install the binary ${name}`);
  const manifest = JSON.parse(projectFile("package.json"));
  assert.equal(manifest.name, name);
  assert.deepEqual(manifest.bin, { [name]: "src/main.ts" });
  assert.ok(existsSync(join(PROJECT, "tsconfig.json")), "the project has no tsconfig.json");
});

/** The files of src that are code: all but the skills, which are instructions for an agent. */
function codeFiles(): string[] {
  const skillDirs = skills().map((name) => join(PROJECT, skillDir(name)));
  return projectFiles(join(PROJECT, "src")).filter((file) => !skillDirs.some((dir) => file.startsWith(`${dir}/`)));
}

Then("every file of the project's src, besides its skills, is typescript", function () {
  const files = codeFiles();
  assert.ok(files.length > 0, "the project has no src");
  for (const file of files) {
    assert.equal(extname(file), ".ts", `${file} is not typescript`);
  }
});

/** The relative imports of a typescript file: the files of the project it imports. */
function relativeImports(file: string): string[] {
  const specifiers = [...readFileSync(file, "utf8").matchAll(/^(?:import|export)\b[^;]*?\bfrom\s+"(\.{1,2}\/[^"]+)"/gm)].map((match) => match[1] as string);
  return specifiers.map((specifier) => join(dirname(file), specifier));
}

/**
 * The code of the project is what the gg binary is built from: the code of src and every
 * file it imports, and its eval harness. All of it is under src, and no code of the project
 * is anywhere else but in its tests, which are not part of gg.
 */
Then("all of the project's code lives in src", function () {
  const src = join(PROJECT, "src");
  for (const file of srcFiles().filter((file) => file.endsWith(".ts"))) {
    for (const imported of relativeImports(file)) {
      if (imported.endsWith(".json")) {
        continue; // data, such as the version package.json holds, is not code
      }
      assert.ok(imported.startsWith(`${src}/`), `${relative(PROJECT, file)} imports ${relative(PROJECT, imported)}, outside src`);
      assert.ok(existsSync(imported) || existsSync(`${imported}.ts`), `${relative(PROJECT, file)} imports ${relative(PROJECT, imported)}, which does not exist`);
    }
  }
  const elsewhere = projectFiles(PROJECT)
    .map((file) => relative(PROJECT, file))
    .filter((file) => [".ts", ".md", ".json"].some((ext) => file.endsWith(ext)) && /^[^/]+\//.test(file))
    .filter((file) => !["src/", "tests/", "specs/"].some((dir) => file.startsWith(dir)));
  assert.deepEqual(elsewhere, [], "code outside src");
});

/** The eval harness is in src, and nothing the project runs looks for one elsewhere. */
Then("the project's eval harness lives in src", async function () {
  assert.ok(existsSync(join(PROJECT, HARNESS)), `${HARNESS} does not exist`);
  assert.ok(!existsSync(join(PROJECT, "evals")), "the project keeps code in evals/");
  assert.ok(!JSON.parse(projectFile("tsconfig.json")).include.includes("evals"), "tsconfig.json includes evals/");
  assert.ok((await harnessModule()).EVALS.length > 0, "the eval harness has no evals");
});

Then("the project's nix build compiles gg from src", function () {
  assert.match(projectFile("flake.nix"), /bun build --compile src\/main\.ts/);
});

/** The files of src, leaving out the unit tests, which are not part of gg. */
function srcFiles(): string[] {
  return projectFiles(join(PROJECT, "src")).filter((file) => !file.endsWith(".test.ts"));
}

/**
 * Src never runs the program: no file of it that starts a process names the program, and
 * only the files of the feature that runs the project's suites, and of the one that runs
 * herdr's cli to notify herdr (herdr-integration 1.1), start processes at all.
 */
Then("no file of the project's src runs the program {string}", function (program: string) {
  const files = srcFiles().filter((file) => file.endsWith(".ts"));
  assert.ok(files.length > 0, "the project has no src");
  for (const file of files) {
    const code = readFileSync(file, "utf8");
    const runs = ["node:child_process", "Bun.spawn", "Bun.$", 'from "bun"'].some((runs) => code.includes(runs));
    if (runs) {
      assert.ok(/^src\/(test|herdr)\//.test(relative(PROJECT, file)), `${relative(PROJECT, file)} runs programs`);
      assert.ok(!code.includes(`"${program}"`), `${relative(PROJECT, file)} runs ${program}`);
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

Then("each feature folder of the project's src holds unit tests of its code", function () {
  const src = join(PROJECT, "src");
  for (const name of readdirSync(src).filter((each) => lstatSync(join(src, each)).isDirectory())) {
    const files = projectFiles(join(src, name));
    if (!files.some((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))) {
      continue; // a folder with no code, such as one holding only a skill and its evals, has no code to unit test
    }
    assert.ok(files.some((file) => file.endsWith(".test.ts")), `src/${name} holds no unit tests of its code`);
  }
});

/** An entry file wires features together: it imports them and calls them, but defines no code of its own. */
Then("the project's entry file {string} only wires the features together", function (path: string) {
  const entry = projectFile(path);
  for (const [, from = ""] of entry.matchAll(/^import .* from "([^"]+)";$/gm)) {
    assert.ok(!from.startsWith(".") || /^\.\/[^/]+\/[^/]+$/.test(from), `${path} imports ${from}, which is not a feature`);
  }
  for (const definition of [/\bfunction\b/, /\bclass\b/, /=>/, /^(?:export )?(?:const|let|var) /m]) {
    assert.ok(!definition.test(entry), `${path} defines code of its own: ${definition}`);
  }
});

Then("the src of gg test runs the bdds through {string}", function (library: string) {
  const files = projectFiles(join(PROJECT, "src/test")).filter((file) => !file.endsWith(".test.ts"));
  assert.ok(files.some((file) => readFileSync(file, "utf8").includes(`from "${library}"`)), `src/test does not import ${library}`);
  assert.ok(!files.some((file) => readFileSync(file, "utf8").includes("bin/cucumber")), "src/test runs cucumber's command line");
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

/** The items the lockfile holds, each by its file, the headings and parent items it sits under, and its number. */
Then("the lockfile locks the items under their paths:", function (this: World, table: DataTable) {
  const locked = lockfile(this).specs.map((spec) => `${spec.specFile} ${spec.specPath} ${spec.specNumber}`);
  assert.deepEqual(locked, rows(table));
});

/** A json schema, as far as the lockfile's schema uses it. */
interface Schema {
  type?: string;
  properties?: Record<string, Schema>;
  items?: Schema;
  required?: string[];
  additionalProperties?: boolean;
}

/** Checks `value`, at `path`, against `schema`, as json schema checks the keywords the schema uses. */
function validate(value: unknown, schema: Schema, path: string): void {
  const type = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
  assert.ok(schema.type === undefined || schema.type === type, `${path} is ${type}, not ${schema.type}`);
  if (Array.isArray(value) && schema.items) {
    value.forEach((item, at) => validate(item, schema.items as Schema, `${path}[${at}]`));
  }
  if (type === "object") {
    const object = value as Record<string, unknown>;
    for (const name of schema.required ?? []) {
      assert.ok(name in object, `${path} has no ${name}`);
    }
    for (const [name, property] of Object.entries(object)) {
      const known = schema.properties?.[name];
      assert.ok(known || schema.additionalProperties !== false, `${path} has the unknown property ${name}`);
      if (known) {
        validate(property, known, `${path}.${name}`);
      }
    }
  }
}

/** Checks the lockfile against the json schema the template of the specs holds. */
Then("the lockfile matches the schema {string}", function (this: World, template: string) {
  const schema = JSON.parse(projectFile(template)) as Schema;
  assert.equal(schema.type, "object", `${template} is not the schema of a lockfile`);
  validate(lockfile(this), schema, "specs.lock");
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
When("the skill {string} looks for the specs that have drifted with {string}", async function (this: World, name: string, line: string) {
  // The skill runs the gg that runs it, which gg names in GG_BIN.
  skillMentions(name, `\n${line.replace("gg", '"${GG_BIN:-result/bin/gg}"')}\n`);
  await run(this, line);
});

/**
 * The items `gg state ls` lists on stdout, each as `<spec file>:<number>` and its state,
 * whose state the skill checks: the states are the ones the skill names.
 */
function drifted(w: World): string[] {
  assert.equal(w.code, 0, `stderr: ${w.stderr}`);
  const found = w.stdout.split("\n").map((line) => /^(\S+):(\S+) +(\S+)$/.exec(line)?.slice(1) ?? []);
  return found.filter((row) => row.length === 3 && ["added", "modified"].includes(row[2] as string)).map((row) => row.join(" "));
}

Then("the skill {string} checks the specs:", function (this: World, name: string, table: DataTable) {
  skillMentions(name, "The rows whose state is `added` or `modified` have drifted");
  assert.deepEqual(drifted(this), rows(table), `stdout: ${this.stdout}`);
});

Then("the skill {string} has no specs to check", function (this: World, name: string) {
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

/** The hooks the project's skills name, as lines. */
function hookLines(): string[] {
  const files = skills().map((name) => join(PROJECT, skillDir(name), "SKILL.md"));
  const lines = files.flatMap((file) => readFileSync(file, "utf8").split("\n"));
  return lines.filter((line) => line.trimStart().replace(/^"/, "").startsWith("command"));
}

Then("every hook of the project's skills is run by gg", function () {
  const hooks = hookLines();
  assert.ok(hooks.length >= 1, `hooks: ${hooks}`);
  for (const hook of hooks) {
    const gg = '"${GG_BIN:-$CLAUDE_PROJECT_DIR/result/bin/gg}" hook ';
    assert.ok(hook.replaceAll('\\"', '"').includes(gg), `${hook} is not run by gg`);
  }
});

/** The project's skills, by name: the features of src that hold a skill. */
function skills(): string[] {
  return readdirSync(join(PROJECT, "src")).filter((name) => existsSync(join(PROJECT, skillDir(name), "SKILL.md")));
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
Then("every skill of the project has a name and a description in the agentskills.io format", function () {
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
Then("every skill of the project has evals in the agentskills.io format", function () {
  for (const name of skills()) {
    const path = join(skillDir(name), "evals/evals.json");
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
 * The spec of the project's skill `name`: the spec file named as its feature, e.g.
 * `specs/release/release.md` for `src/release`, or else the spec the src of its feature
 * folder references most.
 */
function skillSpec(name: string, specFiles: string[]): string | undefined {
  const named = specFiles.find((file) => file.replace(/\.md$/, "").split("/").pop() === name);
  if (named !== undefined) {
    return named;
  }
  const counts = new Map<string, number>();
  const names = new Map(specFiles.map((file) => [file.replace(/^specs\//, "").replace(/\.md$/, "").split("/").join("-"), file]));
  for (const file of projectFiles(join(PROJECT, "src", name)).filter((each) => /\.ts$/.test(each))) {
    for (const [, ids = ""] of readFileSync(file, "utf8").matchAll(/spec: ([a-z0-9., -]+)/g)) {
      for (const id of ids.split(/,\s*/)) {
        const spec = names.get(id.trim().replace(/-\d+(\.\d+)*$/, ""));
        if (spec !== undefined) {
          counts.set(spec, (counts.get(spec) ?? 0) + 1);
        }
      }
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** The project's skills, each with its spec, the ids of its spec's eval items and its evals, when it has an `evals/evals.json`. */
async function skillsWithSpecs(): Promise<{ name: string; spec: string | undefined; items: Set<string>; path: string; evals: { id: unknown; spec?: unknown }[] | undefined }[]> {
  const { specEvals } = (await import(join(PROJECT, "src/test/graded.ts"))) as { specEvals(root: string, only?: string): { id: string }[] };
  const { specs } = (await import(join(PROJECT, "src/state/lock.ts"))) as { specs(root: string): string[] };
  const specFiles = specs(PROJECT);
  return skills().map((name) => {
    const spec = skillSpec(name, specFiles);
    const items = new Set(spec === undefined ? [] : specEvals(PROJECT, spec).map((item) => item.id));
    const path = join(skillDir(name), "evals/evals.json");
    const evals = existsSync(join(PROJECT, path)) ? (JSON.parse(projectFile(path)).evals as { id: unknown; spec?: unknown }[]) : undefined;
    return { name, spec, items, path, evals };
  });
}

/** Each eval of the project's skills names, in `spec`, an item of the evals section of its skill's spec. */
Then("every eval of the project's skills names an eval item of its skill's spec", async function () {
  for (const { name, spec, items, path, evals } of await skillsWithSpecs()) {
    for (const each of evals ?? []) {
      assert.ok(typeof each.spec === "string" && items.has(each.spec), `${path}: eval ${each.id} names ${JSON.stringify(each.spec)}, which is not an eval item of ${spec ?? `a spec of the skill ${name}`}`);
    }
  }
});

/** A skill whose spec has no evals section items has no evals: no `evals/evals.json`, or one with no evals. */
Then("every skill of the project whose spec has no eval items has no evals", async function () {
  for (const { spec, items, path, evals } of await skillsWithSpecs()) {
    if (items.size === 0) {
      assert.ok((evals ?? []).length === 0, `${path} has evals, but its spec ${spec} has no eval items`);
    }
  }
});

/**
 * The project runs its tests only through `gg test`: each make target that runs unit tests,
 * bdds or evals runs them with it, none runs a test runner or an eval harness itself, and
 * package.json has no script that does.
 */
Then("the project runs its unit tests, bdds and evals only through {string}", function (command: string) {
  const runners = /\bbun test\b|\bcucumber(-js)?\b|src\/test\/evals\.ts|\bvitest\b|\bjest\b/;
  const recipes = projectFile("Makefile").split("\n").filter((line) => line.startsWith("\t"));
  for (const recipe of recipes) {
    assert.ok(!runners.test(recipe), `the Makefile runs tests without ${command}: ${recipe.trim()}`);
  }
  for (const target of ["test", "evals"]) {
    const [, body = ""] = new RegExp(`^${target}:.*\\n((?:\\t.*\\n?)*)`, "m").exec(projectFile("Makefile")) ?? [];
    assert.ok(body.includes(command), `make ${target} does not run ${command}`);
  }
  const scripts = Object.values((JSON.parse(projectFile("package.json")) as { scripts?: Record<string, string> }).scripts ?? {});
  for (const script of scripts) {
    assert.ok(!runners.test(script), `package.json runs tests without ${command}: ${script}`);
  }
});

/**
 * Bounds the tokens each eval consumes: the eval itself, its skill's instructions and,
 * as the worst case of progressive disclosure, every other file of the skill. Tokens are
 * counted conservatively, as one per 3 characters, so the bound holds for any tokenizer. The
 * bound is the token limit the project's .gg.yaml sets in `eval_tokens`, 5000 when it sets none.
 */
Then("every eval of the project's skills, with its skill and the files the skill links, is within the token limit the project's config sets", function () {
  const configured = (Bun.YAML.parse(projectFile(".gg.yaml")) ?? {}) as { eval_tokens?: number };
  const limit = configured.eval_tokens ?? 5000;
  const tokens = (text: string): number => Math.ceil([...text].length / 3);
  for (const name of skills()) {
    const root = join(PROJECT, skillDir(name));
    const details = projectFiles(root).map((file) => relative(root, file)).filter((file) => !file.startsWith("evals/"));
    const skill = details.reduce((sum, file) => sum + tokens(readFileSync(join(root, file), "utf8")), 0);
    const file = join(skillDir(name), "evals/evals.json");
    const { evals } = existsSync(join(PROJECT, file)) ? JSON.parse(projectFile(file)) : { evals: [] };
    for (const each of evals) {
      const used = skill + tokens(JSON.stringify(each));
      assert.ok(used <= limit, `${name} eval ${each.id}: ${used} tokens, more than ${limit}`);
    }
  }
});

/**
 * Checks each skill discloses progressively, as agentskills.io describes it: a SKILL.md
 * short enough to load whole, with the skill's other files linked from it to load on demand.
 */
Then("every skill of the project keeps its instructions short and links the files that hold its details", function () {
  for (const name of skills()) {
    const root = join(PROJECT, skillDir(name));
    const skill = skillFile(name);
    assert.ok(skill.split("\n").length <= 500, `${name}: SKILL.md is longer than 500 lines`);
    // The evals test the skill; they are not part of its instructions.
    const details = projectFiles(root).map((file) => relative(root, file)).filter((file) => file !== "SKILL.md" && !file.startsWith("evals/"));
    for (const file of details) {
      assert.ok(skill.includes(file), `${name}: SKILL.md does not link ${file}`);
    }
  }
});

// gg's version.

Then("stdout mentions the version in the project's package.json", function (this: World) {
  const { version } = JSON.parse(projectFile("package.json")) as { version: string };
  assert.ok(this.stdout.includes(version), `stdout: ${JSON.stringify(this.stdout)}, version: ${version}`);
});

// The eval harness's text.

Then("the eval harness mentions {string}", function (text: string) {
  harnessMentions(text);
});

Then("the eval harness does not mention {string}", function (text: string) {
  assert.ok(!harness().includes(text), `the eval harness mentions ${JSON.stringify(text)}`);
});

// References from src to spec items.

/** The ids of the items of the project's specs, as their bdds tag them: `<spec path joined with ->-<number>`. */
function specIds(): Set<string> {
  const ids = new Set<string>();
  for (const file of projectFiles(join(PROJECT, "specs")).filter((each) => each.endsWith(".md"))) {
    const name = relative(join(PROJECT, "specs"), file).replace(/\.md$/, "").split("/").join("-");
    for (const [, number] of readFileSync(file, "utf8").matchAll(/^(?:\s*- |#+ )(\d+(?:\.\d+)*)\.? /gm)) {
      ids.add(`${name}-${number}`);
    }
  }
  return ids;
}

/** Every `spec: <id>, ...` comment of the project's src names an item of its specs. */
Then("every spec item the project's src references is in the project's specs", function () {
  const ids = specIds();
  const id = String.raw`[A-Za-z0-9_][\w-]*?-\d+(?:\.\d+)*`;
  const reference = new RegExp(String.raw`\bspec:\s*(${id}(?:\s*,\s*${id})*)`, "g");
  const unknown: string[] = [];
  for (const file of projectFiles(join(PROJECT, "src"))) {
    for (const [, listed = ""] of readFileSync(file, "utf8").matchAll(reference)) {
      unknown.push(...listed.split(",").map((each) => each.trim()).filter((each) => !ids.has(each)).map((each) => `${relative(PROJECT, file)}: ${each}`));
    }
  }
  assert.deepEqual(unknown, [], "src references spec items its specs do not have");
});
