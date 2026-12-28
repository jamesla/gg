// The shells the agent's bash tool starts, and what they leave running. Each command the
// agent runs gets a shell of its own, in a process group of its own, which the processes it
// starts in the background, such as tests, stay in after the command returns. gg keeps the
// group of each shell, so that it does not end while any of them is still running.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { BashSpawnContext } from "@earendil-works/pi-coding-agent";

/** How long, in milliseconds, the processes left running are given to end once asked to. */
export const GRACE_MS = 2000;
/** How often, in milliseconds, gg looks whether they have ended. */
const POLL_MS = 50;

/** True while a process of the process group `group` is running. */
export function running(group: number): boolean {
  try {
    process.kill(-group, 0);
    return true;
  } catch (thrown) {
    return (thrown as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Sends `signal` to the process group `group`, if any of it is still running. */
export function signal(group: number, name: NodeJS.Signals): void {
  try {
    process.kill(-group, name);
  } catch {
    // It ended in the meantime.
  }
}

/** Waits until no process of the `groups` is running, or `ms` milliseconds have passed. */
async function ended(groups: number[], ms: number): Promise<number[]> {
  const until = Date.now() + ms;
  let left = groups.filter(running);
  while (left.length > 0 && Date.now() < until) {
    await Bun.sleep(POLL_MS);
    left = left.filter(running);
  }
  return left;
}

/** The shells the agent's bash tool starts, kept so that what they leave running is stopped. */
export class Shells {
  private readonly dir = mkdtempSync(join(tmpdir(), "gg-shells-"));
  /** The file each shell writes its process id to, which is its process group's. */
  private readonly file = join(this.dir, "groups");

  /** Has each shell the bash tool starts write its process group to the file, before its command. */
  readonly hook = (context: BashSpawnContext): BashSpawnContext => ({
    ...context,
    command: `echo $$ >> '${this.file}'\n${context.command}`,
  });

  /** The process groups of the shells started so far. */
  groups(): number[] {
    try {
      return [...new Set(readFileSync(this.file, "utf8").split("\n").filter((line) => line !== "").map(Number))];
    } catch {
      return [];
    }
  }

  /**
   * Stops what the shells left running, such as tests started in the background, and
   * returns once none of it is: asks it to end, then, after `GRACE_MS`, kills what has not.
   */
  async stop(grace = GRACE_MS): Promise<void> {
    const groups = this.groups().filter(running);
    for (const group of groups) {
      signal(group, "SIGTERM");
    }
    const left = await ended(groups, grace);
    for (const group of left) {
      signal(group, "SIGKILL");
    }
    await ended(left, Number.POSITIVE_INFINITY);
    rmSync(this.dir, { recursive: true, force: true });
  }
}
