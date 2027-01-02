// The project config `.gg.yaml`: where it is, what it says, and the one `gg init` writes.
// spec: config-config-1.1, config-config-1.2, config-config-1.3, config-config-1.4, config-config-1.5
// spec: config-config-3.1, config-config-3.2, config-config-3.3, config-config-3.4, config-config-3.5, specs-1.7, specs-1.8
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const CONFIG_FILE = ".gg.yaml";

export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type Thinking = (typeof THINKING_LEVELS)[number];

export interface Config {
  /** The model as `<provider>/<id>`. */
  model: string;
  thinking: Thinking;
  provider: string;
  /** The most tests that may run at once. */
  parallel: number;
  /** The most tokens one eval may use. */
  evalTokens: number;
  /** The most iterations gg apply reworks failing tests. */
  iterations: number;
}

export const DEFAULTS: Config = {
  model: "anthropic/claude-opus-4-7",
  thinking: "low",
  provider: "anthropic",
  parallel: 4,
  evalTokens: 5000,
  iterations: 3,
};

/** The `.gg.yaml` `gg init` writes: getting started, then each option under a line describing it. */
export const CONFIG_TEMPLATE = `# gg's config for this project. gg runs in this directory and the directories under it.
#
# Getting started:
#   1. gg auth                    sign in to your model provider, once
#   2. gg scaffold feature <name> creates specs/<name>/<name>.md to write its specs in
#   3. gg plan                    checks the specs and writes a bdd for each
#   4. gg apply                   generates src until the tests pass
#
# Each option is under a line describing it; uncomment one to set it. GG_<OPTION> wins over it.

# The model gg's agent thinks with, as <provider>/<id> (default ${DEFAULTS.model}).
# model: ${DEFAULTS.model}

# How hard the agent thinks: off, minimal, low, medium, high, xhigh or max (default low).
# thinking: low

# The inference provider gg auth signs in to; only anthropic (oauth) is supported (default anthropic).
# provider: anthropic

# The most tests gg test runs in parallel (default 4).
# parallel: 4

# The most tokens each eval may use (default 5000).
# eval_tokens: 5000

# The most iterations gg apply reworks failing tests (default 3).
# iterations: 3
`;

/** The directory holding `.gg.yaml`: `dir` or the nearest of its parents. */
export function findRoot(dir: string): string | undefined {
  let current = dir;
  for (;;) {
    if (existsSync(join(current, CONFIG_FILE))) return current;
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

/** The top-level `key: value` pairs of a yaml file; comments and nested values are skipped. */
export function parseYaml(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const match = /^([A-Za-z_][\w-]*):\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    let value = match[2]!.replace(/\s+#.*$/, "");
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    if (value !== "") values[match[1]!] = value;
  }
  return values;
}

function positive(name: string, value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${CONFIG_FILE}: ${name} must be a whole number above 0, not "${value}"`);
  return n;
}

/** The config from `.gg.yaml` at `root`, with `GG_<OPTION>` environment variables winning. */
export function loadConfig(root: string, env: Record<string, string | undefined> = process.env): Config {
  const file = join(root, CONFIG_FILE);
  const values = existsSync(file) ? parseYaml(readFileSync(file, "utf8")) : {};
  const get = (key: string) => env[`GG_${key.toUpperCase()}`] || values[key];
  const thinking = get("thinking") ?? DEFAULTS.thinking;
  if (!(THINKING_LEVELS as readonly string[]).includes(thinking)) {
    throw new Error(`${CONFIG_FILE}: thinking must be one of ${THINKING_LEVELS.join(", ")}, not "${thinking}"`);
  }
  const model = get("model") ?? DEFAULTS.model;
  return {
    model: model.includes("/") ? model : `anthropic/${model}`,
    thinking: thinking as Thinking,
    provider: get("provider") ?? DEFAULTS.provider,
    parallel: positive("parallel", get("parallel"), DEFAULTS.parallel),
    evalTokens: positive("eval_tokens", get("eval_tokens"), DEFAULTS.evalTokens),
    iterations: positive("iterations", get("iterations"), DEFAULTS.iterations),
  };
}

/** The project root, or an error telling the user to run `gg init`. */
export function requireRoot(dir: string = process.cwd()): string {
  const root = findRoot(dir);
  if (!root) throw new Error(`no ${CONFIG_FILE} found in ${dir} or its parents; run \`gg init\` to set up a gg project`);
  return root;
}
