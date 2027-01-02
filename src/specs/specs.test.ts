// spec: cli-plan-plan-1.1.1, cli-plan-plan-1.1.2, cli-state-state-1.3
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allItems, formatErrors, hashOf, itemIdOf, numberingErrors, parseSpec, specFiles, specIdOf, titleOf } from "./specs.ts";

const SPEC = `# demo

a demo

## 1. requirements
- 1.1 says hello
  - 1.1.1 in english
- 1.2 says goodbye
ignored line

## 2. evals
* 2.1 says hello when asked
`;

test("parses headings and nested items with their paths", () => {
  const items = parseSpec("specs/demo/demo.md", SPEC);
  expect(items.map((i) => [i.number, i.path, i.parent, i.section])).toEqual([
    ["1", "demo", "", "requirements"],
    ["1.1", "demo > 1. requirements", "1", "requirements"],
    ["1.1.1", "demo > 1. requirements > 1.1", "1.1", "requirements"],
    ["1.2", "demo > 1. requirements", "1", "requirements"],
    ["2", "demo", "", "evals"],
    ["2.1", "demo > 2. evals", "2", "evals"],
  ]);
  expect(items[2]!.raw).toBe("  - 1.1.1 in english");
  expect(items[1]!.line).toBe(6);
  expect(items[0]!.heading).toBe(true);
});

test("ignores items before any heading and files without a title", () => {
  expect(parseSpec("x.md", "- 1.1 before\n")).toEqual([]);
  expect(titleOf("no title")).toBe("");
  expect(parseSpec("x.md", "## 1. a\n- 1.1 b\n")[1]!.path).toBe(" > 1. a");
});

test("hashes the raw line", () => {
  expect(hashOf("## 1. requirements")).toBe("c0b2fde02ba2db631cdddc0cc4c25d763c8b01f34c8b723a46e1483ba44074c7");
});

test("names specs and items by their path", () => {
  expect(specIdOf("specs/cli/plan/plan.md")).toBe("cli-plan-plan");
  expect(specIdOf("specs/specs.md")).toBe("specs");
  expect(itemIdOf({ file: "specs/cli/plan/plan.md", number: "1.4" })).toBe("cli-plan-plan-1.4");
});

test("accepts a well formed spec", () => {
  expect(formatErrors(SPEC)).toEqual([]);
  expect(formatErrors("# s\n\n## 1. r\n# tech stack\n- 1.1 x\n")).toEqual([]);
});

test("reports format errors", () => {
  expect(formatErrors("")).toEqual(["does not start with a `# <name>` title", "has no numbered `## <n>. <name>` heading"]);
  expect(formatErrors("# b\n\n- says hello\n")).toEqual([
    "line 3: item sits under no numbered heading",
    "has no numbered `## <n>. <name>` heading",
  ]);
  expect(formatErrors("# b\n## requirements\n## 1. r\n- x\n")).toEqual([
    "line 2: heading is not numbered as `## <n>. <name>`",
    "line 4: item is not numbered",
  ]);
});

test("finds misnumbered items and headings", () => {
  const items = parseSpec("f.md", "# f\n## 1. r\n- 1.1 a\n- 1.3 b\n  - 1.3.2 c\n## 3. e\n- 2.1 d\n");
  expect(numberingErrors(items).map((e) => [e.item.number, e.expected])).toEqual([
    ["1.3", "1.2"],
    ["1.3.2", "1.3.1"],
    ["3", "2"],
    ["2.1", "3.1"],
  ]);
  expect(numberingErrors(parseSpec("f.md", SPEC))).toEqual([]);
});

test("lists spec files and their items", () => {
  const root = mkdtempSync(join(tmpdir(), "gg-unit-specs-"));
  expect(specFiles(root)).toEqual([]);
  mkdirSync(join(root, "specs", "demo"), { recursive: true });
  writeFileSync(join(root, "specs", "demo", "demo.md"), SPEC);
  writeFileSync(join(root, "specs", "specs.md"), "# specs\n## 1. r\n- 1.1 x\n");
  writeFileSync(join(root, "specs", "notes.txt"), "");
  expect(specFiles(root)).toEqual(["specs/demo/demo.md", "specs/specs.md"]);
  expect(allItems(root)).toHaveLength(8);
});
