// Steps that set up the project gg runs in, and run gg in it.
import { Given, When } from "@cucumber/cucumber";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { GgWorld } from "../support/world.ts";
import { itemsOf } from "../support/specs.ts";

const DEMO_SPEC = `# demo

a demo feature

## 1. requirements
- 1.1 says hello

## 2. evals
- 2.1 says hello when asked
`;

const FIXTURE_STEPS = `import { Given } from "@cucumber/cucumber";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

Given("a step that passes", () => {});
Given("a step that fails", () => {
  throw new Error("this step fails on purpose");
});
Given("I leave the mark {string}", (name: string) => {
  mkdirSync(join(process.cwd(), "marks"), { recursive: true });
  writeFileSync(join(process.cwd(), "marks", name), "");
});
`;

async function gitInit(world: GgWorld, dir = world.dir): Promise<void> {
  await world.mustRun("git init -q", { cwd: dir });
}

Given("a gg project", async function (this: GgWorld) {
  await gitInit(this);
  this.write(".gg.yaml", "# gg project config\n");
});

Given("a gg project with the spec {string}", async function (this: GgWorld, file: string) {
  await gitInit(this);
  this.write(".gg.yaml", "# gg project config\n");
  this.write(file, DEMO_SPEC.replaceAll("demo", file.split("/").at(-1)!.replace(/\.md$/, "")));
});

Given("a git repository without a .gg.yaml", async function (this: GgWorld) {
  await gitInit(this);
});

Given("a directory that is not a git repository", function (this: GgWorld) {
  // the project dir is a fresh temp dir: nothing to do
});

Given("the file {string} containing:", function (this: GgWorld, file: string, content: string) {
  this.write(file, content);
});

Given("the file {string} is deleted", function (this: GgWorld, file: string) {
  rmSync(this.path(file), { force: true });
});

Given("the directory {string}", function (this: GgWorld, dir: string) {
  mkdirSync(this.path(dir), { recursive: true });
});

Given("the changes are committed", async function (this: GgWorld) {
  await this.mustRun("git add -A && git commit -q -m fixture");
});

Given("the project's bdd steps define passing, failing and marking steps", function (this: GgWorld) {
  this.write("tests/bdd/main.ts", FIXTURE_STEPS);
});

Given("the environment variable {string} is {string}", function (this: GgWorld, name: string, value: string) {
  this.env[name] = value.replaceAll("<bin>", this.bin);
});

Given("herdr runs gg in the pane {string}", function (this: GgWorld, pane: string) {
  this.env.HERDR_ENV = "1";
  this.env.HERDR_PANE_ID = pane;
  this.env.HERDR_BIN_PATH = join(this.bin, "herdr");
});

Given("no test runner is installed", function (this: GgWorld) {
  // only the gg wrapper, the herdr stub and the system's basic tools stay on the PATH
  this.env.PATH = `${this.bin}:/usr/bin:/bin`;
});

async function markAll(world: GgWorld, file: string, applied: boolean, numbers?: string[]): Promise<void> {
  const content = world.read(file);
  if (content === undefined) throw new Error(`${file} does not exist`);
  const saved = { queue: [...world.model.queue], reply: world.model.defaultReply };
  world.model.queue.length = 0;
  const before = world.model.requests.length;
  world.model.defaultReply = { kind: "text", text: "passed" };
  try {
    for (const item of itemsOf(content)) {
      if (numbers && !numbers.includes(item.number)) continue;
      await world.mustRun(
        `gg state add '${file}' '${item.number}' --path '${item.path.replaceAll("'", "'\\''")}'${applied ? " --applied" : ""}`,
      );
    }
  } finally {
    // setup requests are not the scenario's: drop them so request counts see only what the scenario runs
    world.model.requests.length = before;
    world.model.queue.push(...saved.queue);
    world.model.defaultReply = saved.reply;
  }
}

Given("the items of {string} are planned", async function (this: GgWorld, file: string) {
  await markAll(this, file, false);
});

Given("the items of {string} are applied", async function (this: GgWorld, file: string) {
  await markAll(this, file, true);
});

Given("the item {string} of {string} is planned", async function (this: GgWorld, number: string, file: string) {
  await markAll(this, file, false, [number]);
});

Given("the item {string} of {string} is applied", async function (this: GgWorld, number: string, file: string) {
  await markAll(this, file, true, [number]);
});

When("I run {string}", async function (this: GgWorld, command: string) {
  this.running = undefined;
  await this.run(command);
});

When("I run {string} in the directory {string}", async function (this: GgWorld, command: string, dir: string) {
  this.running = undefined;
  mkdirSync(this.path(dir), { recursive: true });
  await this.run(command, { cwd: this.path(dir) });
});

When("I start {string}", function (this: GgWorld, command: string) {
  this.running = this.spawn(command);
});

When("I press a key", function (this: GgWorld) {
  if (!this.running) throw new Error("nothing is running");
  this.running.write("x\n");
});

When("I wait for it to exit", async function (this: GgWorld) {
  if (!this.running) throw new Error("nothing is running");
  const running = this.running;
  const timer = setTimeout(() => running.kill(), 60_000);
  const code = await running.exited;
  clearTimeout(timer);
  this.last = { code, stdout: running.stdout, stderr: running.stderr, output: running.output };
  this.running = undefined;
});
