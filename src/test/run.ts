// How `gg test` runs a suite: as a program of its own, in the project directory, with
// gg's environment and any variables it is given, keeping what it writes and passing on
// its stdout as it comes. bun, which runs the suites, and cucumber, which runs the bdds, are
// those compiled into gg: a project using gg needs no bun, nor any other test runner, of its own.

import { type ChildProcessByStdio, spawn } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EVAL_ENV } from "../stub/stub";
import { CUCUMBER_ENV } from "./cucumber";

/** What a program that ran wrote, and the code it exited with: null when it did not run. */
export interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
}

/**
 * Runs a program to its end. `onStdout`, when given, is passed each piece of the
 * program's stdout as the program writes it. `env`, when given, sets variables of the
 * program's environment over gg's own. `input`, when given, is written to its stdin.
 */
export type Run = (command: string, args: string[], cwd: string, onStdout?: (chunk: string) => void, env?: Record<string, string>, input?: string) => Promise<Ran>;

/**
 * What bun preloads in what it runs as gg: it forgets it is to be bun, so that the programs a
 * suite starts, such as gg itself, run as themselves.
 */
const PRELOAD = "delete process.env.BUN_BE_BUN;\n";

/** The file of what bun preloads, written where gg keeps temporary files. */
function preload(): string {
  const file = join(tmpdir(), "gg-bun-preload.js");
  writeFileSync(file, PRELOAD);
  return file;
}

/**
 * gg itself, as a program to start: its compiled binary, or bun running its entry file
 * when gg is not compiled. `main` is gg's entry, as bun names it.
 */
export function self(main: string = Bun.main): string[] {
  return main.startsWith("/$bunfs/") || main.startsWith("B:/~BUN/") ? [process.execPath] : [process.execPath, main];
}

/**
 * The program to start for `command` with `args`: bun is gg's own binary, run as bun, as
 * bun's compiled binaries can be, preloading what makes what it runs forget it; cucumber is
 * gg itself, run as the bdd runner compiled into it.
 */
export function program(command: string, args: string[], env: Record<string, string>, main?: string): { file: string; args: string[]; env: Record<string, string> } {
  if (command === "cucumber") {
    const [file = "", ...before] = self(main);
    return { file, args: [...before, ...args], env: { ...env, [CUCUMBER_ENV]: "1" } };
  }
  if (command !== "bun") {
    return { file: command, args, env };
  }
  // The preload goes after `test`, as `bun test` takes it, or else before the script.
  const at = args.findIndex((arg) => !arg.startsWith("-"));
  const where = at < 0 ? args.length : args[at] === "test" ? at + 1 : at;
  return { file: process.execPath, args: [...args.slice(0, where), "--preload", preload(), ...args.slice(where)], env: { ...env, BUN_BE_BUN: "1" } };
}

/** The variable that names the gg a plan skill runs, which gg sets for its agent. */
export const GG_BIN = "GG_BIN";

/**
 * The environment a suite runs with: gg's own, `parent`, without the `GG_BIN` it inherited,
 * so the bdds and evals run the gg built from the project, never one a gg running them names,
 * nor the `GG_EVAL` it inherited, so the gg they run answers from the stubs they give it, not
 * from its own, unless they set it; then `env` over it. spec: cli-test-test-1.7, cli-test-test-1.17
 */
export function suiteEnv(parent: Record<string, string | undefined>, env: Record<string, string>): Record<string, string | undefined> {
  const { [GG_BIN]: _inherited, [EVAL_ENV]: _inEval, ...rest } = parent;
  return { ...rest, ...env };
}

/** Runs `command` with `args` in `cwd`; a program that cannot be started exits with null. */
export const run: Run = (command, args, cwd, onStdout, env = {}, input) =>
  new Promise((resolve) => {
    const ran: Ran = { code: null, stdout: "", stderr: "" };
    const started = program(command, args, env);
    const stdin: "ignore" | "pipe" = input === undefined ? "ignore" : "pipe";
    const child = spawn(started.file, started.args, { cwd, env: suiteEnv(process.env, started.env), stdio: [stdin, "pipe", "pipe"] }) as ChildProcessByStdio<Writable | null, Readable, Readable>;
    if (input !== undefined) {
      // A program that does not read all of its input may close its stdin first.
      child.stdin?.on("error", () => {});
      child.stdin?.end(input);
    }
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      ran.stdout += chunk;
      onStdout?.(chunk);
    });
    child.stderr.on("data", (chunk) => (ran.stderr += chunk));
    child.on("error", (error) => resolve({ ...ran, stderr: `${ran.stderr}${error.message}\n` }));
    child.on("close", (code) => resolve({ ...ran, code }));
  });
