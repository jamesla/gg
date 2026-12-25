import { expect, test } from "bun:test";

import { sink } from "../../tests/unit/helpers";
import { activityOf, describe, isBash, Log, oneLine } from "./log";

/** The log written when an agent calls the tools `names` in turn. */
function logOf(names: string[]): string {
  const err = sink();
  const log = new Log(true, err.write);
  names.forEach((name) => log.tool(name, undefined));
  log.end();
  return err.text();
}

test("the log names what each tool does", () => {
  expect(logOf(["Grep"])).toBe("searching for 1 pattern ...\n");
  expect(logOf(["find"])).toBe("searching for 1 pattern ...\n");
  expect(logOf(["Edit"])).toBe("writing 1 file ...\n");
  expect(logOf(["write"])).toBe("writing 1 file ...\n");
  expect(logOf(["Skill"])).toBe("calling 1 tool ...\n");
  expect(activityOf("Read")).toBe("reading");
  expect(describe("thinking", 2)).toBe("thinking");
  expect(isBash("Bash") && isBash("bash")).toBe(true);
  expect(isBash("read")).toBe(false);
});

test("the log counts a run of one activity on one running line", () => {
  expect(logOf(["Grep", "Read", "Read", "Grep"])).toBe(
    "searching for 1 pattern ...\nreading 1 file ...\rreading 2 files ...\nsearching for 1 pattern ...\n",
  );
});

test("the log says thinking once per line", () => {
  const err = sink();
  const log = new Log(true, err.write);
  log.activity("thinking");
  log.activity("thinking");
  log.tool("read", {});
  log.activity("thinking");
  log.end();
  log.end();
  expect(err.text()).toBe("thinking ...\nreading 1 file ...\nthinking ...\n");
});

test("the log shows each command on its own line", () => {
  const err = sink();
  const log = new Log(true, err.write);
  log.tool("read", {});
  log.tool("bash", { command: "git diff\n --stat" });
  log.tool("Bash", { command: "ls" });
  log.tool("bash", {});
  log.tool("bash", null);
  expect(err.text()).toBe("reading 1 file ...\nbash(git diff --stat) ...\nbash(ls) ...\nbash(...) ...\nbash(...) ...\n");
});

test("the log writes nothing unless verbose", () => {
  const err = sink();
  const log = new Log(false, err.write);
  log.tool("read", {});
  log.tool("bash", { command: "ls" });
  log.end();
  expect(err.text()).toBe("");
});

test("oneLine shows a command in full", () => {
  expect(oneLine("git diff --stat HEAD")).toBe("git diff --stat HEAD");
  expect(oneLine("nix develop\n-c  bun test")).toBe("nix develop -c bun test");
  expect(oneLine(" ls ")).toBe("ls");
  expect(oneLine("")).toBe("...");
  const long = "echo ".repeat(100);
  expect(oneLine(long)).toBe(long.trimEnd());
});
