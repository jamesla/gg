// The project's config, `.gg.yaml` at the project root: what gg is configured with when the
// environment does not say otherwise. `gg init` creates it; every other command of gg, but
// help, refuses to run outside a project, which is a directory with a `.gg.yaml` in it or
// in one of its parents.

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

import { reason } from "../state/lock";

/** The config file, at the project root. */
export const CONFIG_FILE = ".gg.yaml";

/** The model gg's agent thinks with when nothing else names one. */
export const DEFAULT_MODEL = "anthropic/claude-opus-5-5";

/** How hard the agent can think, as the pi sdk names its thinking levels. */
export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
/** How hard the agent thinks. */
export type Thinking = (typeof THINKING_LEVELS)[number];

/** The inference provider gg signs in to, and the only one it supports: anthropic, through oauth. */
export const PROVIDER = "anthropic";

/** The most tokens an eval may use when the config sets no limit. spec: config-config-3.4 */
export const DEFAULT_EVAL_TOKENS = 5000;

/** The config `gg init` creates: the defaults, with comments that tell a user how to get started. */
export const CONFIG = `# gg's config for this project. gg runs in this directory and the directories under it.
#
# Getting started:
#   1. gg auth                    sign in to your model provider, once
#   2. gg scaffold feature <name> creates specs/<name>/<name>.md to write its specs in
#   3. gg plan --fix              checks the specs and writes a bdd for each
#   4. gg apply                   generates src until the tests pass, then builds the app
#
# The model gg's agent thinks with, as <provider>/<id>. GG_MODEL, when set, wins over it.
model: ${DEFAULT_MODEL}

# Optional, uncomment to set:
# How hard the agent thinks: ${THINKING_LEVELS.join(", ")}. Without it, pi's default.
# thinking: medium
# The inference provider gg auth signs in to. Only ${PROVIDER} (oauth) is supported.
# provider: ${PROVIDER}
# The most tokens each eval gg test runs may use. Without it, ${DEFAULT_EVAL_TOKENS}.
# eval_tokens: ${DEFAULT_EVAL_TOKENS}
# The most tests gg test runs in parallel at once. Without it, as many as the machine runs in parallel, at least 2.
# parallel: 4
`;

/** What `.gg.yaml` configures. What it does not set has no value. */
export interface Config {
  /** The model gg's agent thinks with, as `<provider>/<id>`. */
  model?: string;
  /** How hard the agent thinks. */
  thinking?: Thinking;
  /** The inference provider gg signs in to. */
  provider?: typeof PROVIDER;
  /** The most tokens an eval may use. spec: config-config-3.4 */
  evalTokens?: number;
  /** The most tests that may run in parallel at once. spec: config-config-1.5 */
  parallel?: number;
}

/** Whether `value` is a whole number above zero. */
function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

/** Whether `value` is a thinking level. */
function isThinking(value: unknown): value is Thinking {
  return THINKING_LEVELS.some((level) => level === value);
}

/** A value of the config that is set: not missing nor empty. */
function isSet(value: unknown): boolean {
  return value !== undefined && value !== null;
}

/** The `.gg.yaml` of the project `dir` is in: in `dir` or the nearest of its parents. */
export function findConfig(dir: string): string | undefined {
  for (let at = dir; ; at = dirname(at)) {
    const file = join(at, CONFIG_FILE);
    if (existsSync(file) && statSync(file).isFile()) {
      return file;
    }
    if (dirname(at) === at) {
      return undefined;
    }
  }
}

/** Why gg refuses to run in `dir`, if it does: there is no `.gg.yaml` in it or its parents. */
export function outsideProject(dir: string): string | undefined {
  return findConfig(dir) === undefined
    ? `no ${CONFIG_FILE} found in ${dir} or its parents: run \`gg init\` to start a gg project, or run gg in one`
    : undefined;
}

/** The config of the project `dir` is in, or why it cannot be read. With no `.gg.yaml`, nothing is configured. */
export function readConfig(dir: string): { config: Config; failure?: string } {
  const file = findConfig(dir);
  if (file === undefined) {
    return { config: {} };
  }
  let parsed: unknown;
  try {
    parsed = Bun.YAML.parse(readFileSync(file, "utf8"));
  } catch (thrown) {
    return { config: {}, failure: `cannot read ${file}: ${reason(thrown)}` };
  }
  if (parsed === null || parsed === undefined) {
    return { config: {} };
  }
  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    return { config: {}, failure: `cannot read ${file}: it is not a mapping of keys to values` };
  }
  const { model, thinking, provider, eval_tokens: evalTokens, parallel } = parsed as Record<string, unknown>;
  if (isSet(model) && typeof model !== "string") {
    return { config: {}, failure: `cannot read ${file}: model is not a <provider>/<id>` };
  }
  if (isSet(thinking) && !isThinking(thinking)) {
    return { config: {}, failure: `cannot read ${file}: thinking is not one of ${THINKING_LEVELS.join(", ")}` };
  }
  if (isSet(provider) && provider !== PROVIDER) {
    return { config: {}, failure: `cannot read ${file}: the inference provider ${String(provider)} is not supported: only ${PROVIDER} (oauth) is` };
  }
  if (isSet(evalTokens) && !isCount(evalTokens)) {
    return { config: {}, failure: `cannot read ${file}: eval_tokens is not a number of tokens above zero` };
  }
  // spec: config-config-1.5
  if (isSet(parallel) && !isCount(parallel)) {
    return { config: {}, failure: `cannot read ${file}: parallel is not a number of tests above zero` };
  }
  return {
    config: {
      ...(isCount(evalTokens) ? { evalTokens } : {}),
      ...(isCount(parallel) ? { parallel } : {}),
      ...(model ? { model: model as string } : {}),
      ...(isThinking(thinking) ? { thinking } : {}),
      ...(provider === PROVIDER ? { provider } : {}),
    },
  };
}
