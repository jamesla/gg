// Steps that script the stub model and the stub oauth backend, and check what they received.
import { Given, Then, When } from "@cucumber/cucumber";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { GgWorld } from "../support/world.ts";
import { StubOAuth, STUB_ACCESS_TOKEN, STUB_CODE } from "../support/stub-oauth.ts";

Given("the stub model replies {string}", function (this: GgWorld, text: string) {
  this.model.defaultReply = { kind: "text", text };
});

Given("the stub model replies {string} to prompts containing {string}", function (this: GgWorld, text: string, contains: string) {
  this.model.rules.push({ contains, reply: { kind: "text", text } });
});

Given("the stub model replies to prompts containing {string}:", function (this: GgWorld, contains: string, text: string) {
  this.model.rules.push({ contains, reply: { kind: "text", text } });
});

Given("the stub model first calls the tool {string} with:", function (this: GgWorld, name: string, input: string) {
  this.model.queue.push({ kind: "tool", name, input: JSON.parse(input) });
});

Given("the stub model takes {int} second(s) to reply", function (this: GgWorld, seconds: number) {
  this.model.delayMs = seconds * 1000;
});

Given("the stub model takes {int} milliseconds to reply", function (this: GgWorld, ms: number) {
  this.model.delayMs = ms;
});

Given("the stub model reports {int} input tokens per request", function (this: GgWorld, tokens: number) {
  this.model.inputTokens = tokens;
});

Then("the stub model received no request", function (this: GgWorld) {
  assert.equal(this.model.requests.length, 0, `the stub model got ${this.model.requests.length} requests`);
});

Then("the stub model received a request", function (this: GgWorld) {
  assert.ok(this.model.requests.length > 0, "the stub model got no request");
});

Then("a prompt to the stub model contains {string}", function (this: GgWorld, text: string) {
  const all = this.model.requests.map((r) => r.text);
  assert.ok(
    all.some((t) => t.toLowerCase().includes(text.toLowerCase())),
    `no prompt contained "${text}"; prompts:\n${all.map((t) => t.slice(0, 2000)).join("\n-----\n")}`,
  );
});

Then("no prompt to the stub model contains {string}", function (this: GgWorld, text: string) {
  const hit = this.model.requests.find((r) => r.text.includes(text));
  assert.equal(hit, undefined, `a prompt contained "${text}"`);
});

Then("a prompt to the stub model contains both {string} and {string}", function (this: GgWorld, a: string, b: string) {
  const all = this.model.requests.map((r) => r.text.toLowerCase());
  assert.ok(
    all.some((t) => t.includes(a.toLowerCase()) && t.includes(b.toLowerCase())),
    `no prompt contained both "${a}" and "${b}"`,
  );
});

Then("the stub model was asked for the model {string}", function (this: GgWorld, model: string) {
  const models = this.model.requests.map((r) => String(r.body.model));
  assert.ok(models.length > 0, "the stub model got no request");
  assert.ok(models.every((m) => m === model), `models asked for: ${models.join(", ")}`);
});

Then("the stub model was asked for a model containing {string}", function (this: GgWorld, part: string) {
  const models = this.model.requests.map((r) => String(r.body.model));
  assert.ok(models.length > 0, "the stub model got no request");
  assert.ok(models.every((m) => m.includes(part)), `models asked for: ${models.join(", ")}`);
});

function thinkingOf(body: Record<string, any>): string {
  return JSON.stringify({ thinking: body.thinking ?? null, output_config: body.output_config ?? null });
}

Then("the stub model remembers the thinking settings as {string}", function (this: GgWorld, name: string) {
  const first = this.model.requests[0];
  assert.ok(first, "the stub model got no request");
  (this as any).thinking = { ...((this as any).thinking ?? {}), [name]: thinkingOf(first.body) };
  this.model.requests.length = 0;
});

Then("the thinking settings are the same as {string}", function (this: GgWorld, name: string) {
  const first = this.model.requests[0];
  assert.ok(first, "the stub model got no request");
  assert.equal(thinkingOf(first.body), (this as any).thinking?.[name]);
  this.model.requests.length = 0;
});

Then("the thinking settings differ from {string}", function (this: GgWorld, name: string) {
  const first = this.model.requests[0];
  assert.ok(first, "the stub model got no request");
  assert.notEqual(thinkingOf(first.body), (this as any).thinking?.[name]);
});

Then("the stub model never had more than {int} request(s) in flight", function (this: GgWorld, n: number) {
  assert.ok(this.model.requests.length > 0, "the stub model got no request");
  assert.ok(this.model.maxInFlight <= n, `it had ${this.model.maxInFlight} in flight at once`);
});

Then("the stub model had more than {int} request(s) in flight at once", function (this: GgWorld, n: number) {
  assert.ok(this.model.maxInFlight > n, `it had at most ${this.model.maxInFlight} in flight at once`);
});

When("I sign in with {string} against the stub oauth backend", async function (this: GgWorld, command: string) {
  this.oauth = new StubOAuth();
  await this.oauth.start();
  this.env.GG_ANTHROPIC_TOKEN_URL = this.oauth.tokenUrl;
  const running = this.spawn(command);
  const url = /https?:\/\/\S*authorize\?\S+/;
  const shown = await running.waitFor(url, 60_000);
  if (shown) {
    const link = new URL(url.exec(running.output)![0]);
    running.write(`${STUB_CODE}#${link.searchParams.get("state") ?? ""}\n`);
  }
  running.endInput();
  const timer = setTimeout(() => running.kill(), 60_000);
  const code = await running.exited;
  clearTimeout(timer);
  this.last = { code, stdout: running.stdout, stderr: running.stderr, output: running.output };
  (this as any).authorizeUrl = shown ? url.exec(running.output)![0] : undefined;
});

Then("gg showed an authorize URL on {string}", function (this: GgWorld, host: string) {
  const link = (this as any).authorizeUrl as string | undefined;
  assert.ok(link, `no authorize URL in:\n${this.output}`);
  assert.ok(new URL(link).host.endsWith(host), `authorize URL ${link} is not on ${host}`);
});

Then("the stub oauth backend exchanged the pasted code for a token", function (this: GgWorld) {
  const requests = this.oauth?.tokenRequests ?? [];
  assert.ok(requests.some((r) => r.includes(STUB_CODE)), `token requests: ${requests.join("\n")}`);
});

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join((e as any).parentPath ?? (e as any).path, e.name));
}

function holdingToken(dir: string): string[] {
  return filesUnder(dir).filter((file) => {
    try {
      return readFileSync(file, "utf8").includes(STUB_ACCESS_TOKEN);
    } catch {
      return false;
    }
  });
}

Then("the credentials are stored readable only by the user", function (this: GgWorld) {
  const files = holdingToken(this.home);
  assert.ok(files.length > 0, "no file under HOME holds the credentials");
  for (const file of files) {
    const mode = statSync(file).mode & 0o077;
    assert.equal(mode, 0, `${file} is readable by others (mode ${(statSync(file).mode & 0o777).toString(8)})`);
  }
});

Then("no file in the project holds the credentials", function (this: GgWorld) {
  assert.deepEqual(holdingToken(this.dir), []);
});

Then("the output does not show the credentials", function (this: GgWorld) {
  assert.ok(!this.output.includes(STUB_ACCESS_TOKEN), "the output shows the access token");
});

Then("herdr was told gg is {string} in the pane {string}", function (this: GgWorld, state: string, pane: string) {
  const log = existsSync(this.herdrLog) ? readFileSync(this.herdrLog, "utf8") : "";
  const lines = log.split("\n").filter((l) => l.includes(pane) && l.includes("report-agent") && l.includes(state));
  assert.ok(lines.length > 0, `herdr got:\n${log}`);
});

Then("herdr was last told gg is {string}", function (this: GgWorld, state: string) {
  const log = existsSync(this.herdrLog) ? readFileSync(this.herdrLog, "utf8") : "";
  const last = log.trim().split("\n").at(-1) ?? "";
  assert.ok(last.includes(state), `herdr got:\n${log}`);
});

Then("herdr was told nothing", function (this: GgWorld) {
  assert.ok(!existsSync(this.herdrLog), `herdr got:\n${existsSync(this.herdrLog) ? readFileSync(this.herdrLog, "utf8") : ""}`);
});
