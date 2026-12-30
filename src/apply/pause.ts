// The pause `gg apply` ends with when it runs interactively: once it is done, it asks on
// stderr to press any key and waits for one, so that its outcome stays on screen until the
// user has seen it.

/** What `gg apply` asks for, on stderr, before it exits when it runs interactively. */
export const PRESS_ANY_KEY = "press any key to continue";

/** The terminal gg runs in: whether it runs interactively, its stdin and stdout a tty, and its keys. */
export interface Terminal {
  /** True when stdin and stdout are a tty. */
  interactive: boolean;
  /** Has the tty pass on each key as it is pressed, ctrl+c among them, or as it did before. */
  raw(on: boolean): void;
  /** Resolves once a key is pressed. */
  key(): Promise<void>;
}

/** The terminal of gg's process. spec: cli-apply-apply-1.17, cli-apply-apply-1.19 */
export function processTerminal(stdin: NodeJS.ReadStream = process.stdin, stdout: { isTTY?: boolean } = process.stdout): Terminal {
  return {
    interactive: stdin.isTTY === true && stdout.isTTY === true,
    raw: (on) => stdin.setRawMode?.(on),
    key: () =>
      new Promise((resolve) => {
        stdin.once("data", () => {
          stdin.pause();
          resolve();
        });
        stdin.resume();
      }),
  };
}

/**
 * Once apply is done, run interactively in `terminal`, asks on stderr, `err`, to press any
 * key, and waits for one, ctrl+c counting as a key, as the tty is raw while it waits, then
 * ends the prompt's line. Not run interactively, it never waits. Either way gg then exits
 * with apply's exit code.
 * spec: cli-apply-apply-1.17, cli-apply-apply-1.18, cli-apply-apply-1.19
 */
export async function pause(terminal: Terminal, err: (text: string) => void): Promise<void> {
  if (!terminal.interactive) {
    return;
  }
  err(PRESS_ANY_KEY);
  terminal.raw(true);
  try {
    await terminal.key();
  } finally {
    terminal.raw(false);
  }
  err("\n");
}
