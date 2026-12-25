import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "../../tests/unit/helpers";
import { init, SPECS, SPECS_FILE } from "./init";

test("init creates the specs file, and nothing else", () => {
  const root = tempDir();
  expect(init(root)).toBeUndefined();
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe(SPECS);
  expect(readdirSync(root)).toEqual(["specs"]);
});

test("init does not overwrite the specs file", () => {
  const root = tempDir();
  mkdirSync(join(root, "specs"));
  writeFileSync(join(root, SPECS_FILE), "mine");
  expect(init(root)).toBe("specs/specs.md already exists");
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe("mine");
});

test("init fails when the layout cannot be created", () => {
  const root = tempDir();
  writeFileSync(join(root, "specs"), "a file, not a directory");
  expect(init(root)).toStartWith("cannot create specs/specs.md: ");
});
