import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "../../tests/unit/helpers";
import { EVALS_DATA } from "../test/graded";
import { promptFor, writePrompts } from "./prompts";

/** Writes `content` to `path` in the project `root`. */
function file(root: string, path: string, content: string): void {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), content);
}

const A = "# a\n\n## 1. requirements\n- 1.1 one thing\n\n## 2. evals\n- 2.1 does one thing well\n- 2.2 does another thing well # stubbed\n";

/** The evals data of the project `root`. */
function data(root: string): unknown {
  return JSON.parse(readFileSync(join(root, EVALS_DATA), "utf8"));
}

// spec: cli-plan-plan-1.24
test("writePrompts writes a prompt for each eval item, named as bdd tags do, when there is no evals data", () => {
  const root = tempDir();
  file(root, "specs/a.md", A);
  expect(writePrompts(root)).toBe(2);
  expect(data(root)).toEqual({
    evals: [
      { id: 1, spec: "a-2.1", prompt: "In this project, show that it does one thing well. Run what you need to, then reply with what you found." },
      { id: 2, spec: "a-2.2", prompt: "In this project, show that it does another thing well. Run what you need to, then reply with what you found." },
    ],
  });
  expect(writePrompts(root)).toBe(0);
});

// spec: cli-plan-plan-1.24
test("writePrompts keeps the prompts the evals data gives, and what else it holds, adding only those missing", () => {
  const root = tempDir();
  file(root, "specs/a.md", A);
  file(root, EVALS_DATA, JSON.stringify({ skill_name: "a", evals: [{ id: 3, spec: "a-2.1", prompt: "do it" }, { id: "x", spec: "b-2.1", prompt: "other" }] }));
  expect(writePrompts(root)).toBe(1);
  expect(data(root)).toEqual({
    skill_name: "a",
    evals: [
      { id: 3, spec: "a-2.1", prompt: "do it" },
      { id: "x", spec: "b-2.1", prompt: "other" },
      { id: 4, spec: "a-2.2", prompt: promptFor({ file: "specs/a.md", number: "2.2", id: "a-2.2", description: "does another thing well", stubbed: true }) },
    ],
  });
});

// spec: cli-plan-plan-1.24
test("writePrompts writes nothing for a project with no eval items, nor for an item with no text", () => {
  const root = tempDir();
  file(root, "specs/a.md", "# a\n\n## 1. requirements\n- 1.1 one thing\n\n## 2. evals\n- 2.1\n");
  expect(writePrompts(root)).toBe(0);
  expect(() => readFileSync(join(root, EVALS_DATA))).toThrow();
});
