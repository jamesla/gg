// How `gg test` runs a suite: as a program of its own, in the project directory, with
// gg's environment and any variables it is given, keeping what it writes and passing on
// its stdout as it comes.

import { spawn } from "node:child_process";

/** What a program that ran wrote, and the code it exited with: null when it did not run. */
export interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
}

/**
 * Runs a program to its end. `onStdout`, when given, is passed each piece of the
 * program's stdout as the program writes it. `env`, when given, sets variables of the
 * program's environment over gg's own.
 */
export type Run = (command: string, args: string[], cwd: string, onStdout?: (chunk: string) => void, env?: Record<string, string>) => Promise<Ran>;

/** Runs `command` with `args` in `cwd`; a program that cannot be started exits with null. */
export const run: Run = (command, args, cwd, onStdout, env = {}) =>
  new Promise((resolve) => {
    const ran: Ran = { code: null, stdout: "", stderr: "" };
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      ran.stdout += chunk;
      onStdout?.(chunk);
    });
    child.stderr.on("data", (chunk) => (ran.stderr += chunk));
    child.on("error", (error) => resolve({ ...ran, stderr: `${ran.stderr}${error.message}\n` }));
    child.on("close", (code) => resolve({ ...ran, code }));
  });
