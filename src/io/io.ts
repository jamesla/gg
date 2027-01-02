// Reading from the terminal: a pasted line, or any keypress.
// spec: cli-apply-apply-1.6, cli-auth-auth-1.1
import type { Readable } from "node:stream";

/** Resolves with the first line of `input`, or what it held when it ended. */
export function readLine(input: Readable = process.stdin): Promise<string> {
  return new Promise((resolve) => {
    let text = "";
    const done = () => {
      input.off("data", onData);
      input.off("end", done);
      input.pause();
      resolve(text.split("\n")[0]!.replace(/\r$/, ""));
    };
    const onData = (chunk: Buffer | string) => {
      text += chunk.toString();
      if (text.includes("\n")) done();
    };
    input.on("data", onData);
    input.on("end", done);
    input.resume();
  });
}

/** Resolves on the first keypress, or when `input` ends. */
export function waitForKey(input: Readable & { isTTY?: boolean; setRawMode?: (raw: boolean) => void } = process.stdin): Promise<void> {
  return new Promise((resolve) => {
    const raw = Boolean(input.isTTY && input.setRawMode);
    if (raw) input.setRawMode!(true);
    const done = () => {
      input.off("data", done);
      input.off("end", done);
      if (raw) input.setRawMode!(false);
      input.pause();
      resolve();
    };
    input.on("data", done);
    input.on("end", done);
    input.resume();
  });
}
