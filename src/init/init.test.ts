import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "../../tests/unit/helpers";
import { CONFIG, CONFIG_FILE } from "../config/config";
import { BOARD_SPEC, CLAUDE, CLAUDE_FILE, inGitRepository, init, OUTSIDE_GIT, SPECS, SPECS_FILE } from "./init";

/** A new directory at the root of a git repository. spec: cli-init-init-1.5 */
function repo(): string {
  const root = tempDir();
  mkdirSync(join(root, ".git"));
  return root;
}

test("init creates the specs file and the board example feature, and nothing else", () => {
  const root = repo();
  expect(init(root)).toBeUndefined();
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe(SPECS);
  expect(readFileSync(join(root, "specs/board/board.md"), "utf8")).toBe(BOARD_SPEC);
  expect(readFileSync(join(root, CONFIG_FILE), "utf8")).toBe(CONFIG);
  expect(readFileSync(join(root, CLAUDE_FILE), "utf8")).toBe(CLAUDE);
  expect(readdirSync(root).sort()).toEqual([".gg.yaml", ".git", CLAUDE_FILE, "specs"]);
  expect(readdirSync(join(root, "specs")).sort()).toEqual(["board", "specs.md"]);
});

test("init creates only the config in a project whose specs exist, and scaffolds no board", () => {
  const root = repo();
  mkdirSync(join(root, "specs"));
  writeFileSync(join(root, SPECS_FILE), "mine");
  expect(init(root)).toBeUndefined();
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe("mine");
  expect(readdirSync(join(root, "specs"))).toEqual(["specs.md"]);
  expect(readFileSync(join(root, CONFIG_FILE), "utf8")).toBe(CONFIG);
});

test("init creates the specs file, but no board, in a specs directory that holds a feature", () => {
  const root = repo();
  mkdirSync(join(root, "specs/todo"), { recursive: true });
  writeFileSync(join(root, "specs/todo/todo.md"), "mine");
  expect(init(root)).toBeUndefined();
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe(SPECS);
  expect(readdirSync(join(root, "specs")).sort()).toEqual(["specs.md", "todo"]);
});

test("init creates the specs and the board, but leaves the config, in a project that has only a config", () => {
  const root = repo();
  writeFileSync(join(root, CONFIG_FILE), "mine");
  expect(init(root)).toBeUndefined();
  expect(readFileSync(join(root, CONFIG_FILE), "utf8")).toBe("mine");
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe(SPECS);
  expect(readFileSync(join(root, "specs/board/board.md"), "utf8")).toBe(BOARD_SPEC);
});

test("init creates nothing in a project that has every component", () => {
  const root = repo();
  init(root);
  writeFileSync(join(root, SPECS_FILE), "mine");
  expect(init(root)).toBeUndefined();
  expect(readFileSync(join(root, SPECS_FILE), "utf8")).toBe("mine");
});

test("init fails when the layout cannot be created", () => {
  const root = join(repo(), "a-file");
  writeFileSync(root, "a file, not a directory");
  expect(init(root)).toStartWith("cannot create specs/specs.md: ");
});

test("init refuses to run outside a git repository, and creates nothing", () => {
  const root = tempDir();
  expect(init(root)).toBe(OUTSIDE_GIT);
  expect(readdirSync(root)).toEqual([]);
});

test("init runs in a directory under the root of a git repository", () => {
  const root = join(repo(), "app");
  mkdirSync(root);
  expect(inGitRepository(root)).toBe(true);
  expect(init(root)).toBeUndefined();
  expect(inGitRepository(tempDir())).toBe(false);
});

test("init leaves a CLAUDE.md that is already there", () => {
  const root = repo();
  writeFileSync(join(root, CLAUDE_FILE), "mine");
  expect(init(root)).toBeUndefined();
  expect(readFileSync(join(root, CLAUDE_FILE), "utf8")).toBe("mine");
});

test("CLAUDE.md is the template of specs/cli/init/CLAUDE.md", () => {
  expect(CLAUDE).toBe(readFileSync(join(import.meta.dirname, "../../specs/cli/init/CLAUDE.md"), "utf8"));
});
