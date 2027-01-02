// spec: cli-init-init-1.1, cli-init-init-1.2, cli-init-init-1.3, cli-init-init-1.4, cli-init-init-1.5
// spec: cli-scaffold-feature-feature-1.1, cli-scaffold-feature-feature-1.2
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG_TEMPLATE } from "../config/config.ts";
import { scaffoldFeature } from "../scaffold/scaffold.ts";
import { formatErrors, numberingErrors, parseSpec } from "../specs/specs.ts";
import { CLAUDE_MD, FEATURE, SPECS_MD } from "../templates/templates.ts";
import { BOARD_SPEC, init, inGitRepo } from "./init.ts";

const repo = () => {
  const root = mkdtempSync(join(tmpdir(), "gg-unit-init-"));
  mkdirSync(join(root, ".git"));
  return root;
};

test("initialises a project with a board feature, then creates nothing more", () => {
  const root = repo();
  expect(init(root)).toEqual([".gg.yaml", "specs/specs.md", "CLAUDE.md", "specs/board/board.md"]);
  expect(readFileSync(join(root, ".gg.yaml"), "utf8")).toBe(CONFIG_TEMPLATE);
  expect(readFileSync(join(root, "specs/specs.md"), "utf8")).toBe(SPECS_MD);
  expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toBe(CLAUDE_MD);
  expect(readFileSync(join(root, "specs/board/board.md"), "utf8")).toBe(BOARD_SPEC);
  expect(init(root)).toEqual([]);
});

test("the board spec passes plan's checks", () => {
  expect(formatErrors(BOARD_SPEC)).toEqual([]);
  expect(numberingErrors(parseSpec("specs/board/board.md", BOARD_SPEC))).toEqual([]);
  expect(BOARD_SPEC).toContain("card");
});

test("scaffolds no board when a feature exists", () => {
  const root = repo();
  mkdirSync(join(root, "specs", "todo"), { recursive: true });
  writeFileSync(join(root, "specs", "todo", "todo.md"), "# todo\n");
  expect(init(root)).toEqual([".gg.yaml", "specs/specs.md", "CLAUDE.md"]);
});

test("refuses to run outside a git repository", () => {
  const root = mkdtempSync(join(tmpdir(), "gg-unit-init-"));
  expect(inGitRepo(root)).toBe(false);
  expect(() => init(root)).toThrow("git");
  mkdirSync(join(root, ".git"));
  mkdirSync(join(root, "sub"));
  expect(inGitRepo(join(root, "sub"))).toBe(true);
});

test("scaffolds a feature from the template", () => {
  const root = repo();
  expect(scaffoldFeature(root, "hello-world")).toBe("specs/hello-world/hello-world.md");
  expect(readFileSync(join(root, "specs/hello-world/hello-world.md"), "utf8")).toBe(FEATURE.replaceAll("<arg>", "hello-world"));
  expect(() => scaffoldFeature(root, "hello-world")).toThrow("already exists");
  expect(() => scaffoldFeature(root, "Bad Name")).toThrow("not a feature name");
});
