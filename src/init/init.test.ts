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

test("init creates only the config in a project whose specs exist, and scaffolds no board", () => {
  const root = tempDir();
  mkdirSync(join(root, "specs"));
  writeFileSync(join(root, SPECS_FILE), "mine");
  expect(init(root)).toBeUndefined();
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe("mine");
  expect(readdirSync(join(root, "specs"))).toEqual(["specs.md"]);
  expect(readFileSync(join(root, CONFIG_FILE), "utf8")).toBe(CONFIG);
});

test("init creates the specs file, but no board, in a specs directory that holds a feature", () => {
  const root = tempDir();
  mkdirSync(join(root, "specs/todo"), { recursive: true });
  writeFileSync(join(root, "specs/todo/todo.md"), "mine");
  expect(init(root)).toBeUndefined();
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe(SPECS);
  expect(readdirSync(join(root, "specs")).sort()).toEqual(["specs.md", "todo"]);
});

test("init creates the specs and the board, but leaves the config, in a project that has only a config", () => {
  const root = tempDir();
  writeFileSync(join(root, CONFIG_FILE), "mine");
  expect(init(root)).toBeUndefined();
  expect(readFileSync(join(root, CONFIG_FILE), "utf8")).toBe("mine");
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe(SPECS);
  expect(readFileSync(join(root, "specs/board/board.md"), "utf8")).toBe(BOARD_SPEC);
});

test("init creates nothing in a project that has every component", () => {
  const root = tempDir();
  init(root);
  writeFileSync(join(root, SPECS_FILE), "mine");
  expect(init(root)).toBeUndefined();
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe("mine");
});

test("init fails when the layout cannot be created", () => {
  const root = join(tempDir(), "a-file");
  writeFileSync(root, "a file, not a directory");
  expect(init(root)).toStartWith("cannot create specs/specs.md: ");
});
