import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { project, tempDir } from "../../tests/unit/helpers";
import { CONFIG, CONFIG_FILE, DEFAULT_EVAL_TOKENS, DEFAULT_MODEL, findConfig, outsideProject, PROVIDER, readConfig, THINKING_LEVELS } from "./config";

test("the config gg init creates sets only the default model, with comments on how to get started", () => {
  const lines = CONFIG.split("\n").filter((line) => line.trim() !== "" && !line.startsWith("#"));
  expect(lines).toEqual([`model: ${DEFAULT_MODEL}`]);
  expect(CONFIG).toContain("# The model gg's agent thinks with");
  for (const command of ["gg auth", "gg plan --fix", "gg apply"]) {
    expect(CONFIG).toMatch(new RegExp(`^#.*${command}`, "m"));
  }
  const root = tempDir();
  writeFileSync(join(root, CONFIG_FILE), CONFIG);
  expect(readConfig(root)).toEqual({ config: { model: DEFAULT_MODEL } });
});

test("the config is found in the directory or the nearest of its parents", () => {
  const root = project();
  const under = join(root, "a/b");
  mkdirSync(under, { recursive: true });
  expect(findConfig(under)).toBe(join(root, CONFIG_FILE));
  expect(outsideProject(under)).toBeUndefined();
  writeFileSync(join(root, "a", CONFIG_FILE), "model: near/est\n");
  expect(readConfig(under)).toEqual({ config: { model: "near/est" } });
});

test("outside a project there is no config, and gg says to run gg init", () => {
  const outside = tempDir();
  mkdirSync(join(outside, CONFIG_FILE));
  expect(findConfig(outside)).toBeUndefined();
  expect(outsideProject(outside)).toBe(`no .gg.yaml found in ${outside} or its parents: run \`gg init\` to start a gg project, or run gg in one`);
  expect(readConfig(outside)).toEqual({ config: {} });
});

test("a config without a model configures nothing", () => {
  for (const content of ["", "# only a comment\n", "model:\n", "other: 1\n"]) {
    expect(readConfig(project(content))).toEqual({ config: {} });
  }
});

test("a config that is not yaml, not a mapping or whose model is not text cannot be read", () => {
  for (const [content, why] of [
    ["model: [nope\n", ""],
    ["- a\n", "it is not a mapping of keys to values"],
    ["just text\n", "it is not a mapping of keys to values"],
    ["model: 1\n", "model is not a <provider>/<id>"],
    ["thinking: very\n", "thinking is not one of off, minimal, low, medium, high, xhigh, max"],
    ["thinking: 1\n", "thinking is not one of"],
    ["provider: openai\n", "the inference provider openai is not supported: only anthropic (oauth) is"],
    ["eval_tokens: [a]\n", "eval_tokens is not a number of tokens above zero"],
    ["eval_tokens: 0\n", "eval_tokens is not a number of tokens above zero"],
    ["eval_tokens: 1.5\n", "eval_tokens is not a number of tokens above zero"],
  ] as const) {
    const root = project(content);
    const read = readConfig(root);
    expect(read.config).toEqual({});
    expect(read.failure).toStartWith(`cannot read ${join(root, CONFIG_FILE)}: ${why}`);
  }
});

test("a config configures how hard the agent thinks and the inference provider", () => {
  for (const thinking of THINKING_LEVELS) {
    expect(readConfig(project(`thinking: ${thinking}\n`))).toEqual({ config: { thinking } });
  }
  expect(readConfig(project(`model: a/b\nthinking: high\nprovider: ${PROVIDER}\n`))).toEqual({ config: { model: "a/b", thinking: "high", provider: "anthropic" } });
  expect(readConfig(project("thinking:\nprovider:\neval_tokens:\n"))).toEqual({ config: {} });
});

// spec: config-config-3.4
test("a config configures the most tokens an eval may use, 5000 unless it says, and tells how in its comments", () => {
  expect(readConfig(project("eval_tokens: 20000\n"))).toEqual({ config: { evalTokens: 20000 } });
  expect(DEFAULT_EVAL_TOKENS).toBe(5000);
  expect(CONFIG).toContain("The most tokens each eval gg test runs may use. Without it, 5000.");
  expect(CONFIG).toContain("\n# eval_tokens: 5000\n");
});

// spec: config-config-1.5
test("a config configures the most tests that may run in parallel at once, and tells how in its comments", () => {
  expect(readConfig(project("parallel: 3\n"))).toEqual({ config: { parallel: 3 } });
  expect(readConfig(project("parallel:\n"))).toEqual({ config: {} });
  for (const value of ["0", "1.5", "many", "[2]"]) {
    expect(readConfig(project(`parallel: ${value}\n`)).failure).toEndWith("parallel is not a number of tests above zero");
  }
  expect(CONFIG).toContain("\n# parallel: 4\n");
  expect(CONFIG).toContain("The most tests gg test runs in parallel at once.");
});

test("the config gg init creates tells how to set the thinking level and the inference provider, in comments", () => {
  expect(CONFIG).toContain("\n# thinking: medium\n");
  expect(CONFIG).toContain("\n# provider: anthropic\n");
  expect(CONFIG).toContain(THINKING_LEVELS.join(", "));
});
