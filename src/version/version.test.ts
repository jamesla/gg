// spec: cli-version-version-1.1
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VERSION, versionOf } from "./version";

test("the version of gg is the one of its package.json", () => {
  const manifest = JSON.parse(readFileSync(join(import.meta.dirname, "../../package.json"), "utf8")) as { version: string };
  expect(VERSION).toBe(manifest.version);
});

test("a package.json without a version has none", () => {
  expect(versionOf('{"version":"1.2.3"}')).toBe("1.2.3");
  expect(versionOf("{}")).toBe("0.0.0");
  expect(versionOf("null")).toBe("0.0.0");
});
