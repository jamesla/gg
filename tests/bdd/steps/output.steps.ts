// Steps that check what gg did: exit codes, output, files and spec state.
import { Given, Then } from "@cucumber/cucumber";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, type GgWorld } from "../support/world.ts";
import { rowsOf, type State } from "../support/specs.ts";

function code(world: GgWorld): number | null {
  if (!world.last) throw new Error("no command has finished");
  return world.last.code;
}

Then("the command succeeds", function (this: GgWorld) {
  assert.equal(code(this), 0, `exited ${code(this)}:\n${this.output}`);
});

Then("the command fails", function (this: GgWorld) {
  assert.notEqual(code(this), 0, `exited 0:\n${this.output}`);
});

Then("the output contains {string}", function (this: GgWorld, text: string) {
  assert.ok(this.output.includes(text), `"${text}" not in:\n${this.output}`);
});

Then("the output contains:", function (this: GgWorld, text: string) {
  assert.ok(this.output.includes(text), `not in:\n${this.output}`);
});

Then("the output does not contain {string}", function (this: GgWorld, text: string) {
  assert.ok(!this.output.includes(text), `"${text}" is in:\n${this.output}`);
});

Then("the output has a line matching {string}", function (this: GgWorld, pattern: string) {
  const re = new RegExp(pattern);
  assert.ok(this.output.split("\n").some((l) => re.test(l)), `no line matches /${pattern}/ in:\n${this.output}`);
});

Then("the output has exactly one line matching {string}", function (this: GgWorld, pattern: string) {
  const re = new RegExp(pattern);
  const hits = this.output.split("\n").filter((l) => re.test(l));
  assert.equal(hits.length, 1, `${hits.length} lines match /${pattern}/ in:\n${this.output}`);
});

Then("the output has no line matching {string}", function (this: GgWorld, pattern: string) {
  const re = new RegExp(pattern);
  const hit = this.output.split("\n").find((l) => re.test(l));
  assert.equal(hit, undefined, `a line matches /${pattern}/ in:\n${this.output}`);
});

Then("the output shows {string} before {string}", function (this: GgWorld, a: string, b: string) {
  const i = this.output.indexOf(a);
  const j = this.output.indexOf(b, i < 0 ? 0 : i + a.length);
  assert.ok(i >= 0 && j >= 0, `"${a}" then "${b}" not in:\n${this.output}`);
});

Then("the last line of the output matches {string}", function (this: GgWorld, pattern: string) {
  const last = this.output.trimEnd().split("\n").at(-1) ?? "";
  assert.match(last, new RegExp(pattern));
});

Then("every line of the output matches one of:", function (this: GgWorld, table: { raw(): string[][] }) {
  const patterns = table.raw().map((row) => new RegExp(row[0]!));
  const bad = this.output.split("\n").filter((line) => !patterns.some((p) => p.test(line)));
  assert.deepEqual(bad, [], `lines not in the template:\n${bad.join("\n")}\n\nfull output:\n${this.output}`);
});

Then("the output shows the version in gg's package.json", function (this: GgWorld) {
  const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.match(this.output.trim(), new RegExp(`^(gg )?v?${version.replaceAll(".", "\\.")}$`));
});

Then("the file {string} exists", function (this: GgWorld, file: string) {
  assert.ok(existsSync(this.path(file)), `${file} does not exist`);
});

Then("the file {string} does not exist", function (this: GgWorld, file: string) {
  assert.ok(!existsSync(this.path(file)), `${file} exists`);
});

Then("the file {string} contains {string}", function (this: GgWorld, file: string, text: string) {
  const content = this.read(file);
  assert.ok(content !== undefined, `${file} does not exist`);
  assert.ok(content.includes(text), `"${text}" not in ${file}:\n${content}`);
});

Then("the file {string} does not contain {string}", function (this: GgWorld, file: string, text: string) {
  const content = this.read(file) ?? "";
  assert.ok(!content.includes(text), `"${text}" is in ${file}:\n${content}`);
});

Then("the file {string} contains:", function (this: GgWorld, file: string, text: string) {
  const content = this.read(file);
  assert.ok(content !== undefined, `${file} does not exist`);
  assert.equal(content.trimEnd(), text.trimEnd());
});

Then("the file {string} has the content of gg's {string}", function (this: GgWorld, file: string, template: string) {
  const content = this.read(file);
  assert.ok(content !== undefined, `${file} does not exist`);
  assert.equal(content.trimEnd(), readFileSync(join(ROOT, template), "utf8").trimEnd());
});

Then(
  "the file {string} has the content of gg's {string} with {string} as {string}",
  function (this: GgWorld, file: string, template: string, placeholder: string, value: string) {
    const content = this.read(file);
    assert.ok(content !== undefined, `${file} does not exist`);
    const expected = readFileSync(join(ROOT, template), "utf8").replaceAll(placeholder, value);
    assert.equal(content.trimEnd(), expected.trimEnd());
  },
);

Given("I note the content of {string}", function (this: GgWorld, file: string) {
  this.snapshots.set(file, this.read(file));
});

Then("the file {string} is unchanged", function (this: GgWorld, file: string) {
  assert.ok(this.snapshots.has(file), `the content of ${file} was not noted`);
  assert.equal(this.read(file), this.snapshots.get(file));
});

Then("the file {string} was not restored from git", async function (this: GgWorld, file: string) {
  const current = this.read(file);
  if (current === undefined) return;
  const committed = await this.run(`git show HEAD:'${file}'`);
  assert.notEqual(current, committed.stdout, `${file} was restored with its committed content`);
});

Then("the directory {string} holds no file", function (this: GgWorld, dir: string) {
  assert.ok(!existsSync(this.path(dir)), `${dir} exists`);
});

// spec state, read through `gg state ls --all`

async function rows(world: GgWorld) {
  const saved = world.last;
  const run = await world.run("gg state ls --all");
  world.last = saved;
  assert.equal(run.code, 0, `gg state ls --all failed:\n${run.output}`);
  return rowsOf(run.stdout);
}

Then("gg state ls --all lists {string} {string} as {word}", async function (this: GgWorld, file: string, item: string, state: string) {
  const found = (await rows(this)).filter((r) => r.spec === file && r.item === item);
  assert.ok(found.length > 0, `${file} ${item} is not listed`);
  assert.ok(
    found.some((r) => r.state === (state as State)),
    `${file} ${item} is ${found.map((r) => r.state).join(", ")}, not ${state}`,
  );
});

Then("gg state ls --all does not list {string} {string}", async function (this: GgWorld, file: string, item: string) {
  const found = (await rows(this)).filter((r) => r.spec === file && r.item === item);
  assert.deepEqual(found, []);
});

Then("gg state ls --all lists every item of {string} as {word}", async function (this: GgWorld, file: string, state: string) {
  const found = (await rows(this)).filter((r) => r.spec === file);
  assert.ok(found.length > 0, `no item of ${file} is listed`);
  const other = found.filter((r) => r.state !== state);
  assert.deepEqual(other, [], `items of ${file} not ${state}`);
});

// the lockfile

interface Entry {
  specFile: string;
  specPath: string;
  specNumber: string;
  specHash: string;
  appliedHash?: string;
}

function lock(world: GgWorld): Entry[] {
  const content = world.read("specs.lock");
  assert.ok(content !== undefined, "specs.lock does not exist");
  return JSON.parse(content).specs as Entry[];
}

Then("specs.lock has an entry for {string} {string} under {string}", function (this: GgWorld, file: string, number: string, path: string) {
  const entries = lock(this).filter((e) => e.specFile === file && e.specNumber === number);
  assert.ok(entries.some((e) => e.specPath === path), `entries: ${JSON.stringify(entries, null, 2)}`);
});

Then("specs.lock has no entry for {string} {string} under {string}", function (this: GgWorld, file: string, number: string, path: string) {
  const entries = lock(this).filter((e) => e.specFile === file && e.specNumber === number && e.specPath === path);
  assert.deepEqual(entries, []);
});

Then("specs.lock has no entry for {string} {string}", function (this: GgWorld, file: string, number: string) {
  const content = this.read("specs.lock");
  if (content === undefined) return;
  const entries = (JSON.parse(content).specs as Entry[]).filter((e) => e.specFile === file && e.specNumber === number);
  assert.deepEqual(entries, []);
});

Then(
  "specs.lock differs from before only in the entry for {string} {string} under {string}",
  function (this: GgWorld, file: string, number: string, path: string) {
    const before = this.snapshots.get("specs.lock");
    const old = before === undefined ? [] : (JSON.parse(before).specs as Entry[]);
    const now = lock(this);
    const key = (e: Entry) => JSON.stringify(e);
    const isTarget = (e: Entry) => e.specFile === file && e.specNumber === number && e.specPath === path;
    const changed = [
      ...old.filter((e) => !now.some((n) => key(n) === key(e))),
      ...now.filter((e) => !old.some((o) => key(o) === key(e))),
    ];
    assert.ok(changed.length > 0, "specs.lock did not change");
    assert.deepEqual(changed.filter((e) => !isTarget(e)), [], "other entries changed");
  },
);

Then("specs.lock matches the schema in gg's {string}", function (this: GgWorld, template: string) {
  const schema = JSON.parse(readFileSync(join(ROOT, template), "utf8"));
  const content = this.read("specs.lock");
  assert.ok(content !== undefined, "specs.lock does not exist");
  const errors = validate(schema, JSON.parse(content), "lock");
  assert.deepEqual(errors, []);
});

/** A validator for the json schema keywords the lockfile schema uses. */
function validate(schema: any, value: any, at: string): string[] {
  const errors: string[] = [];
  if (schema.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return [`${at} is not an object`];
    for (const key of schema.required ?? []) if (!(key in value)) errors.push(`${at}.${key} is missing`);
    for (const [key, sub] of Object.entries(value)) {
      const property = schema.properties?.[key];
      if (property) errors.push(...validate(property, sub, `${at}.${key}`));
      else if (schema.additionalProperties === false) errors.push(`${at}.${key} is not allowed`);
    }
  } else if (schema.type === "array") {
    if (!Array.isArray(value)) return [`${at} is not an array`];
    value.forEach((v, i) => errors.push(...validate(schema.items ?? {}, v, `${at}[${i}]`)));
  } else if (schema.type === "string") {
    if (typeof value !== "string") errors.push(`${at} is not a string`);
    else if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${at} does not match ${schema.pattern}`);
  }
  return errors;
}
