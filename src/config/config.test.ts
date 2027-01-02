// spec: config-config-1.1, config-config-1.2, config-config-1.3, config-config-1.4, config-config-1.5
// spec: config-config-3.1, config-config-3.2, config-config-3.3, config-config-3.4, specs-1.7, specs-1.8
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG_TEMPLATE, DEFAULTS, findRoot, loadConfig, parseYaml, requireRoot } from "./config.ts";

const dir = () => realpathSync(mkdtempSync(join(tmpdir(), "gg-unit-config-")));

test("finds the nearest .gg.yaml", () => {
  const root = dir();
  writeFileSync(join(root, ".gg.yaml"), "");
  mkdirSync(join(root, "a", "b"), { recursive: true });
  expect(findRoot(join(root, "a", "b"))).toBe(root);
  expect(requireRoot(join(root, "a"))).toBe(root);
  const bare = dir();
  expect(findRoot(bare)).toBeUndefined();
  expect(() => requireRoot(bare)).toThrow(".gg.yaml");
});

test("parses top-level yaml values", () => {
  expect(parseYaml("# c\nmodel: 'a/b'\nparallel: 3 # most\nempty:\n  nested: x\n# thinking: high\nq: \"x\"\n")).toEqual({
    model: "a/b",
    parallel: "3",
    q: "x",
  });
});

test("loads defaults, file values and env overrides", () => {
  const root = dir();
  expect(loadConfig(root, {})).toEqual(DEFAULTS);
  writeFileSync(join(root, ".gg.yaml"), "model: claude-haiku-4-5\nthinking: high\nparallel: 2\neval_tokens: 100\nprovider: anthropic\niterations: 5\n");
  expect(loadConfig(root, {})).toEqual({ model: "anthropic/claude-haiku-4-5", thinking: "high", provider: "anthropic", parallel: 2, evalTokens: 100, iterations: 5 });
  expect(loadConfig(root, { GG_MODEL: "anthropic/x", GG_PARALLEL: "9" })).toMatchObject({ model: "anthropic/x", parallel: 9 });
  writeFileSync(join(root, ".gg.yaml"), "thinking: loud\n");
  expect(() => loadConfig(root, {})).toThrow("thinking must be one of");
  writeFileSync(join(root, ".gg.yaml"), "parallel: 0\n");
  expect(() => loadConfig(root, {})).toThrow("parallel must be");
});

test("the template documents every option under one comment line", () => {
  expect(CONFIG_TEMPLATE).toContain("gg plan");
  expect(CONFIG_TEMPLATE).toContain("gg apply");
  for (const option of ["model", "thinking", "provider", "parallel", "eval_tokens", "iterations"]) {
    const lines = CONFIG_TEMPLATE.split("\n");
    const i = lines.findIndex((l) => l.startsWith(`# ${option}:`));
    expect(i).toBeGreaterThan(1);
    expect(lines[i - 1]!.startsWith("# ")).toBe(true);
    expect(lines[i - 2]).toBe("");
  }
});
