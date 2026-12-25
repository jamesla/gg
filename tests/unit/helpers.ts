// What the unit tests share: directories to work in, streams to read and keys to press.

import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Creates a new empty directory for one test, named without symlinks. */
export function tempDir(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), "gg-unit-")));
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
