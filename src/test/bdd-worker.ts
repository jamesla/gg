// A bdd worker: runs one scenario with the cucumber gg bundles, which the project's step
// definitions get when they import `@cucumber/cucumber`, so the project needs none installed.
// spec: cli-test-test-1.2
import * as cucumber from "@cucumber/cucumber";
import { runCucumber } from "@cucumber/cucumber/api";
import type { Envelope } from "@cucumber/messages";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Writable } from "node:stream";
import { RESULT_PREFIX, type ScenarioResult } from "./bdd.ts";

/** The support code to load: tests/bdd/main.ts, else every ts file under tests/bdd. */
export function supportFiles(root: string): string[] {
  const main = join(root, "tests", "bdd", "main.ts");
  if (existsSync(main)) return [main];
  const files: string[] = [];
  const walk = (dir: string): void => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|js|mjs)$/.test(name)) files.push(full);
    }
  };
  walk(join(root, "tests", "bdd"));
  return files;
}

/** Folds the messages of a run into the scenario's result. */
export function resultOf(envelopes: Envelope[]): ScenarioResult {
  const stepText = new Map<string, string>();
  const testStepToPickleStep = new Map<string, string>();
  for (const e of envelopes) {
    if (e.pickle) for (const step of e.pickle.steps) stepText.set(step.id, step.text);
    if (e.testCase) for (const step of e.testCase.testSteps) if (step.pickleStepId) testStepToPickleStep.set(step.id, step.pickleStepId);
  }
  let ran = false;
  for (const e of envelopes) {
    const finished = e.testStepFinished;
    if (!finished) continue;
    ran = true;
    const status = finished.testStepResult.status;
    if (status === "PASSED" || status === "SKIPPED") continue;
    const pickleStep = testStepToPickleStep.get(finished.testStepId);
    const step = pickleStep ? (stepText.get(pickleStep) ?? "a step") : "a hook";
    const message =
      finished.testStepResult.message?.trim() ||
      (status === "UNDEFINED" ? "the step is undefined" : status === "PENDING" ? "the step is pending" : status.toLowerCase());
    return { ok: false, step, message };
  }
  return ran ? { ok: true } : { ok: false, message: "no scenario ran" };
}

export async function runWorker(root: string, path: string, write: (text: string) => void): Promise<void> {
  Bun.plugin({
    name: "gg-cucumber",
    setup(build) {
      build.module("@cucumber/cucumber", () => ({ exports: { ...cucumber, default: cucumber }, loader: "object" }));
    },
  });
  const envelopes: Envelope[] = [];
  const quiet = new Writable({ write: (_chunk, _encoding, done) => done() });
  await runCucumber(
      {
        sources: { defaultDialect: "en", paths: [path], names: [], tagExpression: "", order: "defined" },
        support: { requireModules: [], requirePaths: [], importPaths: supportFiles(root), loaders: [] },
        runtime: {
          dryRun: false,
          failFast: false,
          filterStacktraces: true,
          parallel: 0,
          retry: 0,
          retryTagFilter: "",
          strict: true,
          worldParameters: {},
        },
        formats: { stdout: "summary", files: {}, publish: false, options: {} },
      },
      { cwd: root, stdout: quiet, stderr: quiet, env: process.env },
      (envelope) => envelopes.push(envelope),
    );
  write(`${RESULT_PREFIX}${JSON.stringify(resultOf(envelopes))}\n`);
}
