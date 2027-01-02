// Steps for running commands, config files, evals, and files of gg's own repository.
import { Then } from "@cucumber/cucumber";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, type GgWorld } from "../support/world.ts";

// a running command

Then("the output shows {string} while gg is still running", async function (this: GgWorld, text: string) {
  assert.ok(this.running, "nothing is running");
  const shown = await this.running.waitFor(text);
  assert.ok(shown, `"${text}" never shown:\n${this.running.output}`);
  assert.ok(!this.running.done, `gg had already exited when "${text}" was shown:\n${this.running.output}`);
});

Then("gg is still running {int} second(s) later", async function (this: GgWorld, seconds: number) {
  assert.ok(this.running, "nothing is running");
  await new Promise((r) => setTimeout(r, seconds * 1000));
  assert.ok(!this.running.done, `gg exited ${this.running.code}:\n${this.running.output}`);
});

// .gg.yaml

const OPTION = /^#?\s?[a-z_]+:(\s|$)/;

function configLines(world: GgWorld): string[] {
  const content = world.read(".gg.yaml");
  assert.ok(content !== undefined, ".gg.yaml does not exist");
  return content.split("\n");
}

Then(".gg.yaml has comment lines mentioning {string}", function (this: GgWorld, text: string) {
  const comments = configLines(this).filter((l) => l.trim().startsWith("#") && !OPTION.test(l.trim()));
  assert.ok(comments.some((l) => l.includes(text)), `no comment mentions "${text}":\n${comments.join("\n")}`);
});

Then(".gg.yaml has the option {string}", function (this: GgWorld, option: string) {
  const re = new RegExp(`^#?\\s?${option}:`);
  assert.ok(configLines(this).some((l) => re.test(l.trim())), `no ${option} option in .gg.yaml`);
});

Then(".gg.yaml documents {string} with the default {string}", function (this: GgWorld, option: string, value: string) {
  const lines = configLines(this);
  const re = new RegExp(`^#?\\s?${option}:`);
  const i = lines.findIndex((l) => re.test(l.trim()));
  assert.ok(i >= 0, `no ${option} option in .gg.yaml`);
  const around = [lines[i - 1] ?? "", lines[i]!].join("\n");
  assert.ok(around.toLowerCase().includes(value.toLowerCase()), `${option} does not show ${value}:\n${around}`);
});

Then("every option in .gg.yaml sits directly under a one line comment describing it", function (this: GgWorld) {
  const lines = configLines(this);
  const options = lines.map((l, i) => [l, i] as const).filter(([l]) => OPTION.test(l.trim()));
  assert.ok(options.length > 0, "no option in .gg.yaml");
  for (const [line, i] of options) {
    const above = (lines[i - 1] ?? "").trim();
    assert.ok(above.startsWith("#") && !OPTION.test(above), `"${line}" is not directly under a comment`);
    const twoAbove = (lines[i - 2] ?? "").trim();
    assert.ok(!twoAbove.startsWith("#") || OPTION.test(twoAbove) || i - 2 < 0 || twoAbove === "", `"${line}" is under more than one comment line`);
  }
});

Then("the options in .gg.yaml are separated by a blank line", function (this: GgWorld) {
  const lines = configLines(this);
  const starts = lines
    .map((l, i) => [l, i] as const)
    .filter(([l]) => OPTION.test(l.trim()))
    .map(([, i]) => i - 1);
  assert.ok(starts.length > 1, "fewer than two options in .gg.yaml");
  for (const start of starts.slice(1)) {
    assert.equal((lines[start - 1] ?? "x").trim(), "", `no blank line before "${lines[start]}"`);
  }
});

// gg's own repository

function skillFiles(): string[] {
  const dir = join(ROOT, ".claude", "skills");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((name) => join(dir, name, "SKILL.md"))
    .filter((file) => existsSync(file));
}

function releaseSkill(): string {
  const file = skillFiles().find((f) => /name:\s*\S*release/i.test(readFileSync(f, "utf8")));
  assert.ok(file, "no claude skill named release under .claude/skills");
  return readFileSync(file, "utf8");
}

Then("gg's repository has a claude skill to release a new version", function () {
  const skill = releaseSkill();
  assert.match(skill, /^---\n[\s\S]*?name:[\s\S]*?description:[\s\S]*?\n---/);
});

Then("the release skill says {string}", function (this: GgWorld, text: string) {
  const skill = releaseSkill();
  assert.ok(skill.toLowerCase().includes(text.toLowerCase()), `the release skill does not say "${text}":\n${skill}`);
});

Then("the release skill says one of {string}", function (this: GgWorld, options: string) {
  const skill = releaseSkill().toLowerCase();
  const said = options.split("|").some((o) => skill.includes(o.trim().toLowerCase()));
  assert.ok(said, `the release skill says none of ${options}`);
});

Then("gg's flake has a default package for every system it supports", async function (this: GgWorld) {
  const run = await this.run(`cd '${ROOT}' && nix flake show path:. --json --no-write-lock-file`);
  assert.equal(run.code, 0, run.output);
  const packages = JSON.parse(run.stdout).packages ?? {};
  const systems = Object.keys(packages);
  assert.ok(systems.length > 0, "the flake has no packages");
  for (const system of systems) assert.ok(packages[system].default, `${system} has no default package`);
});

// evals

interface Eval {
  id: number;
  spec: string;
  prompt: string;
}

function evals(world: GgWorld): Eval[] {
  const content = world.read("tests/evals/evals.json");
  return content === undefined ? [] : (JSON.parse(content).evals as Eval[]);
}

Then("tests\\/evals\\/evals.json has an eval for {string}", function (this: GgWorld, spec: string) {
  assert.ok(evals(this).some((e) => e.spec === spec), `no eval for ${spec}`);
});

Then("tests\\/evals\\/evals.json has no eval for {string}", function (this: GgWorld, spec: string) {
  assert.ok(!evals(this).some((e) => e.spec === spec), `an eval for ${spec} is left`);
});

// gg's own stack (spec: specs-1.1 .. specs-1.5)

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)],
  );
}

Then("gg's source is written in typescript", function () {
  const code = filesUnder(join(ROOT, "src")).filter((f) => /\.(m?[jt]sx?|cjs)$/.test(f));
  assert.ok(code.length > 0, "src has no code");
  const other = code.filter((f) => !/\.tsx?$/.test(f));
  assert.deepEqual(other, [], `non-typescript code in src: ${other.join(", ")}`);
  assert.ok(existsSync(join(ROOT, "tsconfig.json")), "no tsconfig.json");
});

Then("gg's package.json depends on {string}", function (dep: string) {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.ok(pkg.dependencies?.[dep], `package.json does not depend on ${dep}`);
});

Then("gg's source imports {string}", function (mod: string) {
  const hit = filesUnder(join(ROOT, "src")).some((f) => f.endsWith(".ts") && readFileSync(f, "utf8").includes(`"${mod}`));
  assert.ok(hit, `no file in src imports ${mod}`);
});

Then("gg's flake has a default dev shell for every system it supports", async function (this: GgWorld) {
  const run = await this.run(`cd '${ROOT}' && nix flake show path:. --json --no-write-lock-file`);
  assert.equal(run.code, 0, run.output);
  const shells = JSON.parse(run.stdout).devShells ?? {};
  const systems = Object.keys(shells);
  assert.ok(systems.length > 0, "the flake has no dev shells");
  for (const system of systems) assert.ok(shells[system].default, `${system} has no default dev shell`);
});

Then("every bdd in gg's repository is a gherkin feature file", function () {
  const files = filesUnder(join(ROOT, "tests/bdd/features"));
  assert.ok(files.length > 0, "no bdds");
  for (const f of files) {
    assert.ok(f.endsWith(".feature"), `${f} is not a .feature file`);
    assert.match(readFileSync(f, "utf8"), /^Feature: /m, `${f} has no Feature:`);
  }
});
