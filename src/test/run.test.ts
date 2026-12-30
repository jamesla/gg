import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "../../tests/unit/helpers";
import { program, run, self, suiteEnv } from "./run";

test("run runs a program in a directory, keeping what it writes and its exit code", async () => {
  const root = tempDir();
  const ran = await run("sh", ["-c", "pwd; echo err >&2; exit 3"], root);
  expect(ran).toEqual({ code: 3, stdout: `${root}\n`, stderr: "err\n" });
});

test("run passes on the program's stdout as it comes", async () => {
  const chunks: string[] = [];
  const ran = await run("sh", ["-c", "echo one; sleep 0.2; echo two"], tempDir(), (chunk) => chunks.push(chunk));
  expect(ran.stdout).toBe("one\ntwo\n");
  expect(chunks).toEqual(["one\n", "two\n"]);
});

test("a program that cannot be started exits with null, saying why", async () => {
  const ran = await run("gg-no-such-program", [], tempDir());
  expect(ran.code).toBeNull();
  expect(ran.stderr).toContain("gg-no-such-program");
});

test("run sets the variables it is given over gg's environment", async () => {
  const ran = await run("sh", ["-c", 'printf "%s %s" "$TMPDIR" "$HOME"'], tempDir(), undefined, { TMPDIR: "/somewhere" });
  expect(ran.stdout).toBe(`/somewhere ${process.env.HOME}`);
});

test("bun is the bun compiled into gg, so a project needs no bun of its own", async () => {
  const preloaded = program("bun", ["--config=c", "test", "a.test.ts"], { A: "1" });
  expect(preloaded).toMatchObject({ file: process.execPath, env: { A: "1", BUN_BE_BUN: "1" } });
  const file = preloaded.args[3] as string;
  expect(preloaded.args).toEqual(["--config=c", "test", "--preload", file, "a.test.ts"]);
  expect(program("bun", ["a.ts", "--spec"], {}).args).toEqual(["--preload", file, "a.ts", "--spec"]);
  expect(program("bun", ["--version"], {}).args).toEqual(["--version", "--preload", file]);
  expect(program("sh", ["-c", "x"], { A: "1" })).toEqual({ file: "sh", args: ["-c", "x"], env: { A: "1" } });
  const root = tempDir();
  writeFileSync(join(root, "a.ts"), 'console.log(process.env.BUN_BE_BUN ?? "forgotten");\n');
  const ran = await run("bun", ["a.ts"], root, undefined, { PATH: "/nonexistent" });
  expect(ran).toMatchObject({ code: 0, stdout: "forgotten\n" });
});

test("cucumber is gg itself, run as the bdd runner compiled into it", () => {
  expect(self("/$bunfs/root/gg")).toEqual([process.execPath]);
  expect(self("B:/~BUN/root/gg.exe")).toEqual([process.execPath]);
  expect(self("/src/main.ts")).toEqual([process.execPath, "/src/main.ts"]);
  expect(self()).toEqual([process.execPath, Bun.main]);
  expect(program("cucumber", ["--format", "f"], { A: "1" }, "/$bunfs/root/gg")).toEqual({ file: process.execPath, args: ["--format", "f"], env: { A: "1", GG_CUCUMBER: "1" } });
  expect(program("cucumber", ["--format", "f"], {}, "/src/main.ts").args).toEqual(["/src/main.ts", "--format", "f"]);
});

// spec: cli-test-test-1.7
test("a suite runs without the GG_BIN gg inherited, so it runs the gg built from the project", async () => {
  expect(suiteEnv({ GG_BIN: "/elsewhere/gg", HOME: "/h" }, { A: "1" })).toEqual({ HOME: "/h", A: "1" });
  const before = process.env.GG_BIN;
  process.env.GG_BIN = "/elsewhere/gg";
  const ran = await run("sh", ["-c", 'printf "%s" "${GG_BIN-unset}"'], tempDir());
  if (before === undefined) delete process.env.GG_BIN;
  else process.env.GG_BIN = before;
  expect(ran.stdout).toBe("unset");
});

// spec: cli-test-test-1.17
test("a suite runs without the GG_EVAL gg inherited, so the gg it runs answers from the suite's stubs, unless the suite sets it", () => {
  expect(suiteEnv({ GG_EVAL: "1", HOME: "/h" }, { A: "1" })).toEqual({ HOME: "/h", A: "1" });
  expect(suiteEnv({ GG_EVAL: "1" }, { GG_EVAL: "1" })).toEqual({ GG_EVAL: "1" });
});

test("run writes the input it is given to the program's stdin", async () => {
  const ran = await run("sh", ["-c", "cat"], tempDir(), undefined, {}, "an eval prompt");
  expect(ran.stdout).toBe("an eval prompt");
  const ignored = await run("sh", ["-c", "exit 0"], tempDir(), undefined, {}, "x".repeat(1 << 20));
  expect(ignored.code).toBe(0);
});
