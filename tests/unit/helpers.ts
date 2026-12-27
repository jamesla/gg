// What the unit tests share: directories to work in, streams to read and keys to press.

import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Creates a new empty directory for one test, named without symlinks. */
export function tempDir(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), "gg-unit-")));
}

/** Creates a new directory for one test that is a gg project: its .gg.yaml holds `config`, by default nothing but a comment. */
export function project(config = "# a gg project\n"): string {
  const root = tempDir();
  writeFileSync(join(root, ".gg.yaml"), config);
  return root;
}

/** A stream that keeps what is written to it. */
export function sink(): { write: (text: string) => void; text: () => string } {
  let written = "";
  return { write: (text) => void (written += text), text: () => written };
}

/** The keys a user presses, as gg reads them from its stdin. */
export async function* pressed(keys: string): AsyncGenerator<Uint8Array> {
  if (keys !== "") {
    yield new TextEncoder().encode(keys);
  }
}

/**
 * A herdr whose cli only keeps the arguments of each call, one call per line, and the
 * environment of a herdr pane that runs it.
 */
export function fakeHerdr(): { env: Record<string, string>; calls: () => string[] } {
  const dir = tempDir();
  const bin = join(dir, "herdr");
  const log = join(dir, "calls");
  writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n`);
  chmodSync(bin, 0o755);
  return {
    env: { HERDR_ENV: "1", HERDR_PANE_ID: "w1:p1", HERDR_BIN_PATH: bin },
    calls: () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((line) => line !== "") : []),
  };
}
