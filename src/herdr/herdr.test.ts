// spec: herdr-integration-herdr-integration-1.1
import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { herdrCommand, notifyHerdr, whileWorking } from "./herdr.ts";

test("reports nothing unless herdr runs gg in a pane", () => {
  expect(herdrCommand("working", {})).toBeUndefined();
  expect(herdrCommand("working", { HERDR_ENV: "1" })).toBeUndefined();
  notifyHerdr("idle", {});
});

test("builds the report-agent command", () => {
  const command = herdrCommand("working", { HERDR_ENV: "1", HERDR_PANE_ID: "p1" })!;
  expect(command.slice(0, 4)).toEqual(["herdr", "pane", "report-agent", "p1"]);
  expect(command).toContain("working");
  expect(herdrCommand("idle", { HERDR_ENV: "1", HERDR_PANE_ID: "p1", HERDR_BIN_PATH: "/x/herdr" })![0]).toBe("/x/herdr");
});

test("tells herdr working, then idle however the work ends", async () => {
  const dir = mkdtempSync(join(tmpdir(), "gg-unit-herdr-"));
  const bin = join(dir, "herdr");
  const log = join(dir, "log");
  writeFileSync(bin, `#!/bin/sh\necho "$*" >> "${log}"\n`);
  chmodSync(bin, 0o755);
  const env = { HERDR_ENV: "1", HERDR_PANE_ID: "p7", HERDR_BIN_PATH: bin };
  expect(await whileWorking(async () => 5, env)).toBe(5);
  await expect(whileWorking(async () => Promise.reject(new Error("x")), env)).rejects.toThrow("x");
  const lines = readFileSync(log, "utf8").trim().split("\n");
  expect(lines.map((l) => l.split(" ")[8])).toEqual(["working", "idle", "working", "idle"]);
});
