import { expect, test } from "bun:test";

import { tempDir } from "../../tests/unit/helpers";
import { run } from "./run";

test("run runs a program in a directory, keeping what it writes and its exit code", async () => {
  const root = tempDir();
  const ran = await run("sh", ["-c", "pwd; echo err >&2; exit 3"], root);
  expect(ran).toEqual({ code: 3, stdout: `${root}\n`, stderr: "err\n" });
});

test("a program that cannot be started exits with null, saying why", async () => {
  const ran = await run("gg-no-such-program", [], tempDir());
  expect(ran.code).toBeNull();
  expect(ran.stderr).toContain("gg-no-such-program");
});
