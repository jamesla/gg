import { expect, test } from "bun:test";
import { spawn } from "node:child_process";

import { running, Shells, signal } from "./shells";

/** Starts `command` as the bash tool does: in a shell of its own process group, with `shells`' hook. */
function shell(shells: Shells, command: string): Promise<void> {
  const { command: hooked } = shells.hook({ command, cwd: process.cwd(), env: process.env });
  const child = spawn("/bin/sh", ["-c", hooked], { detached: true, stdio: "ignore" });
  return new Promise((resolve) => child.once("exit", () => resolve()));
}

test("the hook has each shell keep its process group before running its command", async () => {
  const shells = new Shells();
  expect(shells.groups()).toEqual([]);
  expect(shells.hook({ command: "make test", cwd: "/p", env: { A: "1" } })).toMatchObject({ cwd: "/p", env: { A: "1" } });
  expect(shells.hook({ command: "make test", cwd: "/p", env: {} }).command).toEndWith("\nmake test");
  await shell(shells, "true");
  await shell(shells, "true");
  expect(shells.groups()).toHaveLength(2);
  await shells.stop();
});

test("stop ends what the shells left running in the background, and returns once none of it runs", async () => {
  const shells = new Shells();
  await shell(shells, "sleep 30 > /dev/null 2>&1 &");
  const [group = 0] = shells.groups();
  expect(running(group)).toBe(true);
  await shells.stop();
  expect(running(group)).toBe(false);
});

test("stop kills what does not end when asked to", async () => {
  const shells = new Shells();
  await shell(shells, "(trap '' TERM; sleep 30) > /dev/null 2>&1 &");
  const [group = 0] = shells.groups();
  await Bun.sleep(100);
  await shells.stop(100);
  expect(running(group)).toBe(false);
});

test("a process group that does not exist is not running, and is not signalled", () => {
  expect(running(2 ** 22 + 12345)).toBe(false);
  expect(() => signal(2 ** 22 + 12345, "SIGTERM")).not.toThrow();
});
