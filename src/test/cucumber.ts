// The bdd runner compiled into gg: cucumber, run through its programmatic api
// (`@cucumber/cucumber/api`), on the project in the directory it runs in. A project's step
// definitions import `@cucumber/cucumber` and get the cucumber compiled into gg, so the
// project needs no cucumber of its own, and the scenarios register with the cucumber that
// runs them.

import * as cucumber from "@cucumber/cucumber";
import { loadConfiguration, runCucumber } from "@cucumber/cucumber/api";
import type { Writable } from "node:stream";

import { EXIT_FAILURE, EXIT_OK } from "../cli/exit";

/** The variable that has gg run as the bdd runner: gg sets it on the gg it starts to run the bdds. */
export const CUCUMBER_ENV = "GG_CUCUMBER";

/** Has every import of `@cucumber/cucumber`, a project's step definitions' among them, get the cucumber compiled into gg. */
export function provideCucumber(): void {
  Bun.plugin({
    name: "gg-cucumber",
    setup(build) {
      build.module("@cucumber/cucumber", () => ({ exports: { ...cucumber, default: cucumber }, loader: "object" }));
    },
  });
}

/**
 * What the runner is given: `--format <format>`, any number of times, `--config <file>` and
 * `--tags <expression>`, as cucumber's command line takes them.
 */
export function options(args: string[]): { formats: string[]; config?: string; tags?: string } {
  const formats: string[] = [];
  let config: string | undefined;
  let tags: string | undefined;
  for (let at = 0; at < args.length; at++) {
    const value = args[at + 1];
    if (args[at] === "--format" && value !== undefined) {
      formats.push(value);
      at++;
    } else if (args[at] === "--config" && value !== undefined) {
      config = value;
      at++;
    } else if (args[at] === "--tags" && value !== undefined) {
      // spec: cli-test-test-3.5
      tags = value;
      at++;
    }
  }
  return { formats, config, ...(tags === undefined ? {} : { tags }) };
}

/**
 * Runs the bdds of the project in `cwd` as its cucumber config says, reporting also in the
 * formats `args` names, only the scenarios the tags it is given name, showing on `stdout` what it shows. Returns the exit code: failure unless every scenario passed.
 */
export async function runBddsOf(args: string[], cwd: string, stdout: Writable = process.stdout): Promise<number> {
  provideCucumber();
  const { formats, config, tags } = options(args);
  // The tags given run only the scenarios they name, of those the config runs.
  const provided = { format: formats, ...(tags === undefined ? {} : { tags }) };
  const { runConfiguration } = await loadConfiguration({ file: config, provided }, { cwd, stdout });
  const { success } = await runCucumber(runConfiguration, { cwd, stdout });
  return success ? EXIT_OK : EXIT_FAILURE;
}
