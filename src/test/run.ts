// How `gg test` runs a suite: as a program of its own, in the project directory, with
// gg's environment, keeping what it writes.

import { spawn } from "node:child_process";

/** What a program that ran wrote, and the code it exited with: null when it did not run. */
export interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Runs a program to its end. */
export type Run = (command: string, args: string[], cwd: string) => Promise<Ran>;

/** Runs `command` with `args` in `cwd`; a program that cannot be started exits with null. */
export const run: Run = (command, args, cwd) =>
  new Promise((resolve) => {
    const ran: Ran = { code: null, stdout: "", stderr: "" };
    const child = spawn(command, args, { cwd, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk) => (ran.stdout += chunk));
    child.stderr.on("data", (chunk) => (ran.stderr += chunk));
    child.on("error", (error) => resolve({ ...ran, stderr: `${ran.stderr}${error.message}\n` }));
    child.on("close", (code) => resolve({ ...ran, code }));
  });
