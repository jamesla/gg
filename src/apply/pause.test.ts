import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";

import { pause, PRESS_ANY_KEY, processTerminal, type Terminal } from "./pause";

// spec: cli-apply-apply-1.17, cli-apply-apply-1.18, cli-apply-apply-1.19

/** A terminal whose key is pressed at once, keeping what gg asked of it. */
function terminal(interactive: boolean): Terminal & { calls: string[] } {
  const calls: string[] = [];
  return {
    interactive,
    calls,
    raw: (on) => void calls.push(`raw ${on}`),
    key: async () => void calls.push("key"),
  };
}

test("run interactively, apply asks on stderr for a key, waits for it with the tty raw, then ends the prompt's line", async () => {
  const shown: string[] = [];
  const tty = terminal(true);
  await pause(tty, (text) => void shown.push(text));
  expect(shown).toEqual([PRESS_ANY_KEY, "\n"]);
  expect(PRESS_ANY_KEY).toBe("press any key to continue");
  expect(tty.calls).toEqual(["raw true", "key", "raw false"]);
});

test("the tty is no longer raw once waiting for a key fails", async () => {
  const tty = { ...terminal(true), key: () => Promise.reject(new Error("gone")) };
  await expect(pause(tty, () => {})).rejects.toThrow("gone");
  expect(tty.calls).toEqual(["raw true", "raw false"]);
});

test("not run interactively, apply never waits", async () => {
  const shown: string[] = [];
  const tty = terminal(false);
  await pause(tty, (text) => void shown.push(text));
  expect(shown).toEqual([]);
  expect(tty.calls).toEqual([]);
});

test("the terminal of gg's process is interactive when stdin and stdout are ttys, and a key is any data on stdin, ctrl+c included", async () => {
  const stdin = Object.assign(new EventEmitter(), { isTTY: true, modes: [] as boolean[], resumed: 0, paused: 0 }) as unknown as NodeJS.ReadStream & {
    modes: boolean[];
    resumed: number;
    paused: number;
  };
  Object.assign(stdin, {
    setRawMode: (on: boolean) => stdin.modes.push(on),
    resume: () => void stdin.resumed++,
    pause: () => void stdin.paused++,
  });
  expect(processTerminal(stdin, { isTTY: true }).interactive).toBe(true);
  expect(processTerminal(stdin, { isTTY: false }).interactive).toBe(false);
  expect(processTerminal(stdin, {}).interactive).toBe(false);
  const tty = processTerminal(stdin, { isTTY: true });
  tty.raw(true);
  const pressed = tty.key();
  expect(stdin.resumed).toBe(1);
  stdin.emit("data", Buffer.from([3]));
  await pressed;
  expect(stdin.paused).toBe(1);
  expect(stdin.modes).toEqual([true]);
  expect(processTerminal().interactive).toBe(process.stdin.isTTY === true && process.stdout.isTTY === true);
});
