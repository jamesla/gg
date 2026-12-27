import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "../../tests/unit/helpers";
import { CONFIG, CONFIG_FILE } from "../config/config";
import { BOARD_SPEC, init, SPECS, SPECS_FILE } from "./init";

test("init creates the specs file and the board example feature, and nothing else", () => {
  const root = tempDir();
  expect(init(root)).toBeUndefined();
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe(SPECS);
  expect(readFileSync(join(root, "specs/board/board.md"), "utf8")).toBe(BOARD_SPEC);
  expect(readFileSync(join(root, CONFIG_FILE), "utf8")).toBe(CONFIG);
  expect(readdirSync(root).sort()).toEqual([".gg.yaml", "specs"]);
  expect(readdirSync(join(root, "specs")).sort()).toEqual(["board", "specs.md"]);
});

test("init fails when the board example feature already exists", () => {
  const root = tempDir();
  mkdirSync(join(root, "specs/board"), { recursive: true });
  writeFileSync(join(root, "specs/board/board.md"), "mine");
  expect(init(root)).toBe("specs/board/board.md already exists");
  expect(readFileSync(join(root, "specs/board/board.md"), "utf8")).toBe("mine");
});

test("init does not overwrite the specs file", () => {
  const root = tempDir();
  mkdirSync(join(root, "specs"));
  writeFileSync(join(root, SPECS_FILE), "mine");
  expect(init(root)).toBe("specs/specs.md already exists");
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe("mine");
  expect(readdirSync(join(root, "specs"))).toEqual(["specs.md"]);
});

test("init fails when the layout cannot be created", () => {
  const root = tempDir();
  writeFileSync(join(root, "specs"), "a file, not a directory");
  expect(init(root)).toStartWith("cannot create specs/specs.md: ");
});

test("init does not overwrite the config", () => {
  const root = tempDir();
  writeFileSync(join(root, CONFIG_FILE), "mine");
  expect(init(root)).toBe(".gg.yaml already exists");
  expect(readFileSync(join(root, CONFIG_FILE), "utf8")).toBe("mine");
});
