// The bdd suite: each scenario of the project's gherkin features, run by the cucumber gg bundles.
// spec: cli-test-test-1.1, cli-test-test-1.2, cli-test-test-1.3, cli-test-test-3.2, cli-test-test-3.3, specs-1.4
import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from "@cucumber/gherkin";
import { IdGenerator } from "@cucumber/messages";
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { selfCommand } from "../self/self.ts";

export const FEATURES_DIR = "tests/bdd/features";
export const WORKER_ENV = "GG_BDD_WORKER";
export const RESULT_PREFIX = "GG_BDD_RESULT ";

export interface Scenario {
  feature: string;
  name: string;
  line: number;
  tags: string[];
}

export interface ScenarioResult {
  ok: boolean;
  step?: string;
  message?: string;
}

export function featureFiles(root: string): string[] {
  const dir = join(root, FEATURES_DIR);
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  const walk = (current: string): void => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith(".feature")) files.push(relative(root, full).split(sep).join("/"));
    }
  };
  walk(dir);
  return files;
}

/** Every scenario of a feature file, each example of an outline its own, with its tags. */
export function scenariosOf(feature: string, text: string): Scenario[] {
  const newId = IdGenerator.incrementing();
  const document = new Parser(new AstBuilder(newId), new GherkinClassicTokenMatcher()).parse(text);
  const lines = new Map<string, number>();
  const visit = (children: readonly any[]): void => {
    for (const child of children) {
      if (child.rule) visit(child.rule.children);
      const scenario = child.scenario;
      if (!scenario) continue;
      lines.set(scenario.id, scenario.location.line);
      for (const examples of scenario.examples) for (const row of examples.tableBody) lines.set(row.id, row.location.line);
    }
  };
  visit(document.feature?.children ?? []);
  return compile(document, feature, newId).map((pickle) => ({
    feature,
    name: pickle.name,
    line: lines.get(pickle.astNodeIds.at(-1)!) ?? lines.get(pickle.astNodeIds[0]!) ?? 0,
    tags: pickle.tags.map((t) => t.name.replace(/^@/, "")),
  }));
}

export function listScenarios(root: string): Scenario[] {
  return featureFiles(root).flatMap((file) => scenariosOf(file, readFileSync(join(root, file), "utf8")));
}

/** Reads the result a worker printed. */
export function parseWorkerOutput(output: string): ScenarioResult {
  const line = output.split("\n").find((l) => l.startsWith(RESULT_PREFIX));
  if (!line) {
    const tail = output.trim().split("\n").slice(-6).join("\n");
    return { ok: false, message: tail || "the scenario did not run" };
  }
  return JSON.parse(line.slice(RESULT_PREFIX.length)) as ScenarioResult;
}

/** Runs one scenario in a gg worker process of its own. */
export function runScenario(root: string, scenario: Scenario, command: string[] = selfCommand()): Promise<ScenarioResult> {
  return new Promise((resolve) => {
    const child = spawn(command[0]!, command.slice(1), {
      cwd: root,
      env: { ...process.env, [WORKER_ENV]: `${scenario.feature}:${scenario.line}` },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("close", () => resolve(parseWorkerOutput(output)));
  });
}
