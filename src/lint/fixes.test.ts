import { expect, test } from "bun:test";

import { apply, type Fix, isNumber, isSafe, lines, numberOf, offending, parse, schemaErrors, show, summary } from "./fixes";

function fixOf(file: string, number: string, suggested: string): Fix {
  return { file, number, suggested };
}

/** A fix to item 1.1 of specs/a.md. */
function simple(suggested: string): Fix {
  return fixOf("specs/a.md", "1.1", suggested);
}

test("lines are a text without what ends them", () => {
  expect(lines("")).toEqual([]);
  expect(lines("a\nb\n")).toEqual(["a", "b"]);
  expect(lines("a\r\n\nb")).toEqual(["a", "", "b"]);
});

test("parse reads an array of fixes", () => {
  expect(parse(" []\n")).toEqual([]);
  const output = `[
    {"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
    {"specFile": "specs/b.md", "specNumber": "2", "suggestedFix": ""}
  ]`;
  expect(parse(output)).toEqual([fixOf("specs/a.md", "1.1", "- 1.1 one"), fixOf("specs/b.md", "2", "")]);
});

test("parse rejects what is not an array of fixes", () => {
  expect(() => parse("PASS")).toThrow();
  expect(() => parse("{}")).toThrow("not an array");
  expect(() => parse("[1]")).toThrow("item 0 is not a fix");
  const valid = { specFile: "a", specNumber: "1", suggestedFix: "y" };
  expect(parse(JSON.stringify([valid]))).toHaveLength(1);
  for (const key of Object.keys(valid)) {
    expect(() => parse(JSON.stringify([{ ...valid, [key]: undefined }]))).toThrow("item 0 is not a fix");
  }
  expect(() => parse(JSON.stringify([valid, { ...valid, specNumber: "" }]))).toThrow("item 1 is not a fix");
});

test("isNumber tells item numbers from words", () => {
  expect(["1", "1.10.2"].every(isNumber)).toBe(true);
  expect(["", "specs", "1..2", "1.a"].some(isNumber)).toBe(false);
});

test("schema errors are none for an array of fixes", () => {
  expect(schemaErrors([])).toEqual([]);
  const fixes = [
    { specFile: "specs/a.md", specNumber: "1.2.1", suggestedFix: "- 1.2.1 one" },
    { specFile: "specs/b/c.md", specNumber: "2", suggestedFix: "" },
  ];
  expect(schemaErrors(fixes)).toEqual([]);
});

test("schema errors say what does not match", () => {
  expect(schemaErrors({})).toEqual(["output must be of type array"]);
  expect(schemaErrors(["specs/a.md"])).toEqual(["output[0] must be of type object"]);
  expect(schemaErrors([{}])).toEqual([
    "output[0] is missing specFile",
    "output[0] is missing specNumber",
    "output[0] is missing suggestedFix",
  ]);
  expect(schemaErrors([{ specFile: 1, specNumber: 1, suggestedFix: 1 }])).toEqual([
    "output[0].specFile must be of type string",
    "output[0].specNumber must be of type string",
    "output[0].suggestedFix must be of type string",
  ]);
  const valid = { specFile: "specs/a.md", specNumber: "1", suggestedFix: "y" };
  const invalid = { specFile: "README.md", specNumber: "one", suggestedFix: "", why: "" };
  expect(schemaErrors([valid, invalid])).toEqual([
    "output[1].specFile must match ^specs/.+\\.md$",
    "output[1].specNumber must match ^[0-9]+(\\.[0-9]+)*$",
    "output[1] must not have the property why",
  ]);
  for (const specFile of ["specs/.md", "specs/a.txt", "specs/a\n.md", ""]) {
    expect(schemaErrors([{ ...valid, specFile }])).toHaveLength(1);
  }
});

test("numberOf reads the number a spec line starts with", () => {
  expect(numberOf("- 1.2 one thing")).toBe("1.2");
  expect(numberOf("  - 1.2.1 nested")).toBe("1.2.1");
  expect(numberOf("* 3 starred")).toBe("3");
  expect(numberOf("## 1. usage")).toBe("1");
  expect(numberOf("4.1 bare")).toBe("4.1");
  expect(numberOf("# specs")).toBe("specs");
  expect(numberOf("")).toBeUndefined();
  expect(numberOf("  - ")).toBeUndefined();
});

test("offending is the line of the item", () => {
  const content = "# a\n\n## 1. requirements\n- 1.1 one thing\n- 1.10 ten\n";
  expect(offending(simple(""), content)).toBe("- 1.1 one thing");
  expect(offending(fixOf("a.md", "1", ""), content)).toBe("## 1. requirements");
  expect(offending(fixOf("a.md", "1.10", ""), content)).toBe("- 1.10 ten");
  expect(offending(fixOf("a.md", "1.2", ""), content)).toBeUndefined();
  expect(offending(simple(""), "")).toBeUndefined();
});

test("show marks a replacement with both lines and a deletion with the deleted line", () => {
  expect(show(simple("- 1.1 one"), "- 1.1 one thing")).toBe(
    "  # specs/a.md 1.1 will be replaced\n  ~ - 1.1 one thing\n    -> - 1.1 one\n",
  );
  expect(show(simple(""), "- 1.1 one thing")).toBe("  # specs/a.md 1.1 will be deleted\n  - - 1.1 one thing\n");
  expect(show(fixOf("a.md", "2", ""), undefined)).toBe("  # a.md 2 will be deleted\n  - (not found)\n");
  expect(show(fixOf("a.md", "1.1.1", "  - 1.1.1 b"), "  - 1.1.1 a  ")).toBe(
    "  # a.md 1.1.1 will be replaced\n  ~ - 1.1.1 a\n    -> - 1.1.1 b\n",
  );
});

test("summary counts the fixes and the items ignored", () => {
  expect(summary(1, 2, 120)).toBe("Lint: 1 changed, 2 rejected, 120 previously passing (ignored).\n");
});

test("only files inside the project are safe", () => {
  const safe = (file: string) => isSafe(fixOf(file, "1", "b"));
  expect(["README.md", "specs/a/a.md"].every(safe)).toBe(true);
  expect(["", "/etc/passwd", "../x", "specs/../../x", "./x"].some(safe)).toBe(false);
});

test("apply replaces the offending line", () => {
  const fix = simple("- 1.1 B");
  expect(apply(fix, "# a\n- 1.1 b\n- 1.2 c\n")).toBe("# a\n- 1.1 B\n- 1.2 c\n");
  expect(apply(fix, "# a\n- 1.1 b")).toBe("# a\n- 1.1 B");
  expect(apply(fix, "- 1.1 b\n- 1.1 b\n")).toBe("- 1.1 B\n- 1.1 b\n");
});

test("apply deletes the offending line when nothing is suggested", () => {
  expect(apply(simple(""), "# a\n- 1.1 b\n- 1.2 c\n")).toBe("# a\n- 1.2 c\n");
  expect(apply(simple(""), "- 1.1 b\n")).toBe("");
});

test("apply fails when the item is missing", () => {
  expect(apply(simple("- 1.1 B"), "# a\n- 1.2 c\n")).toBeUndefined();
  expect(apply(simple("- 1.1 B"), "")).toBeUndefined();
});
