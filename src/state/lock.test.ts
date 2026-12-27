import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "../../tests/unit/helpers";
import { add, drift, entries, FILE, hash, type Item, items, locked, order, read, reason, rm, save, ls, snapshot } from "./lock";

/** A project directory whose specs hold the items of `content`. */
function project(content: string): string {
  const root = tempDir();
  mkdirSync(join(root, "specs"));
  writeFileSync(join(root, "specs/a.md"), content);
  return root;
}

function numbers(found: Item[]): string[] {
  return found.map((item) => item.number);
}

test("reason is the message of whatever was thrown", () => {
  expect(reason(new Error("boom"))).toBe("boom");
  expect(reason("boom")).toBe("boom");
});

test("read is the content of a file that can be read", () => {
  const root = project("- 1 a\n");
  expect(read(join(root, "specs/a.md"))).toBe("- 1 a\n");
  expect(read(join(root, "specs/b.md"))).toBeUndefined();
});

test("hash is the sha256 of the text", () => {
  const abc = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  expect(hash(["abc"])).toBe(abc);
  expect(hash(["abc", "", ""])).toBe(abc);
  expect(hash(["abc", "d"])).not.toBe(abc);
});

test("items are the numbered lines", () => {
  const content = "# a\n\nabout a\n\n## 1. requirements\n- 1.1 one\n  - 1.1.1 nested\n- 1.2 two\n";
  expect(numbers(items("specs/a.md", content))).toEqual(["1", "1.1", "1.1.1", "1.2"]);
  expect(items("specs/a.md", content)[0]?.file).toBe("specs/a.md");
  expect(items("specs/a.md", "# a\n\nabout a\n")).toEqual([]);
});

test("an item holds the lines up to the next item", () => {
  const hashes = (content: string) => items("specs/a.md", content).map((item) => item.hash);
  const before = hashes("- 1.1 one\n```\n2 is in a block\n```\n\n- 1.2 two\n");
  expect(before).toHaveLength(2);
  expect(before[1]).toBe(hash(["- 1.2 two"]));
  const after = hashes("- 1.1 one\n```\n3 is in a block\n```\n- 1.2 two\n");
  expect(before[0]).not.toBe(after[0]);
  expect(before[1]).toBe(after[1]);
});

test("snapshot reads every spec file in order", () => {
  const root = tempDir();
  expect(snapshot(root)).toEqual([]);
  mkdirSync(join(root, "specs/sub"), { recursive: true });
  writeFileSync(join(root, "specs/sub/b.md"), "- 1 b\n");
  writeFileSync(join(root, "specs/a.md"), "- 1 a\n- 2 a\n");
  writeFileSync(join(root, "specs/notes.txt"), "- 1 notes\n");
  writeFileSync(join(root, "other.md"), "- 1 other\n");
  const found = snapshot(root).map((item) => `${item.file} ${item.number}`);
  expect(found).toEqual(["specs/a.md 1", "specs/a.md 2", "specs/sub/b.md 1"]);
});

test("save writes the lockfile", () => {
  const root = tempDir();
  expect(save(root, items("specs/a.md", "- 1.1 abc\n"))).toBeUndefined();
  const specs = [{ specFile: "specs/a.md", specHash: hash(["- 1.1 abc"]), specNumber: "1.1", specPath: "" }];
  expect(JSON.parse(readFileSync(join(root, FILE), "utf8"))).toEqual({ specs });
  expect(save(root, [])).toBeUndefined();
  expect(readFileSync(join(root, FILE), "utf8")).toBe('{\n  "specs": []\n}\n');
});

test("save fails when the lockfile cannot be written", () => {
  const root = tempDir();
  mkdirSync(join(root, FILE));
  expect(save(root, [])).toStartWith("failed to write specs.lock: ");
});

test("locked counts the items the lockfile holds unchanged, drift the others", () => {
  const root = project("- 1 a\n- 2 a\n- 3 a\n");
  expect(locked(root)).toBe(0);
  expect(drift(root)).toHaveLength(3);
  save(root, snapshot(root));
  expect(locked(root)).toBe(3);
  expect(drift(root)).toEqual([]);
  writeFileSync(join(root, "specs/a.md"), "- 1 a\n- 2 b\n- 4 a\n");
  expect(locked(root)).toBe(1);
  expect(numbers(drift(root))).toEqual(["2", "4"]);
  for (const lock of ["not json", "[]", "null"]) {
    writeFileSync(join(root, FILE), lock);
    expect(locked(root)).toBe(0);
  }
});

test("entries are the items the lockfile holds", () => {
  const root = project("- 1 a\n");
  expect(entries(root)).toEqual([]);
  save(root, snapshot(root));
  expect(entries(root)).toEqual(snapshot(root));
  const specs = [{ specFile: "specs/a.md" }, { specFile: "specs/a.md", specNumber: "1" }, 1, null];
  writeFileSync(join(root, FILE), JSON.stringify({ specs }));
  expect(entries(root)).toEqual([]);
});

test("add adds an item to the lockfile in order", () => {
  const root = project("- 1.2 a\n- 1.10 b\n- 2 c\n");
  for (const number of ["1.10", "2", "1.2"]) {
    expect(add(root, "specs/a.md", number)).toBeUndefined();
  }
  expect(numbers(entries(root))).toEqual(["1.2", "1.10", "2"]);
  expect(locked(root)).toBe(3);
});

test("add replaces what the lockfile held for the item", () => {
  const root = project("- 1 a\n- 2 b\n");
  add(root, "specs/a.md", "1");
  add(root, "specs/a.md", "2");
  writeFileSync(join(root, "specs/a.md"), "- 1 A\n- 2 b\n");
  expect(locked(root)).toBe(1);
  add(root, "specs/a.md", "1");
  expect(numbers(entries(root))).toEqual(["1", "2"]);
  expect(locked(root)).toBe(2);
});

test("add fails for an item the specs do not have", () => {
  const root = project("- 1 a\n");
  expect(add(root, "specs/a.md", "2")).toBe("specs/a.md 2 is not in the specs");
  expect(add(root, "specs/b.md", "1")).toBe("specs/b.md 1 is not in the specs");
  expect(read(join(root, FILE))).toBeUndefined();
});

test("rm removes an item from the lockfile", () => {
  const root = project("- 1 a\n- 2 b\n");
  save(root, snapshot(root));
  expect(rm(root, "specs/a.md", "1")).toBeUndefined();
  expect(numbers(entries(root))).toEqual(["2"]);
  expect(rm(root, "specs/a.md", "1")).toBe("specs/a.md 1 is not in specs.lock");
  expect(rm(root, "specs/b.md", "2")).toBe("specs/b.md 2 is not in specs.lock");
  expect(numbers(entries(root))).toEqual(["2"]);
});

test("ls lists each item of the specs as it is next to the lockfile", () => {
  const root = project("- 1 a\n- 2 b\n- 4 d\n- 5 e\n");
  expect(ls(tempDir(), true)).toBe("\n0 modified, 0 added, 0 unchanged\n");
  const allAdded = `
specs/a.md:1  added
specs/a.md:2  added
specs/a.md:4  added
specs/a.md:5  added

0 modified, 4 added, 0 unchanged
`;
  expect(ls(root, false)).toBe(allAdded);
  expect(ls(root, true)).toBe(allAdded);
  save(root, snapshot(root));
  expect(ls(root, false)).toBe("\n0 modified, 0 added, 4 unchanged\n");
  writeFileSync(join(root, "specs/a.md"), "- 1 a\n- 2 B\n- 3 c\n- 5 e\n");
  const drifted = "\nspecs/a.md:2  modified\nspecs/a.md:3  added\n";
  const unchanged = "\nspecs/a.md:1  unchanged\nspecs/a.md:5  unchanged\n";
  const summary = "\n1 modified, 1 added, 2 unchanged\n";
  expect(ls(root, false)).toBe(`${drifted}${summary}`);
  expect(ls(root, true)).toBe(`${drifted}${unchanged}${summary}`);
});

test("items are ordered by file, then by number, part by part", () => {
  const item = (number: string, file = "a") => ({ file, number, hash: "" });
  expect(order(item("9"), item("x"))).toBeLessThan(0);
  expect(order(item("x"), item("9"))).toBeGreaterThan(0);
  expect(order(item("1.2"), item("1.10"))).toBeLessThan(0);
  expect(order(item("1"), item("1.1"))).toBeLessThan(0);
  expect(order(item("1.1"), item("1"))).toBeGreaterThan(0);
  expect(order(item("1"), item("1"))).toBe(0);
  expect(order(item("2", "a"), item("1", "b"))).toBeLessThan(0);
  expect(order(item("1", "b"), item("2", "a"))).toBeGreaterThan(0);
});

/** A spec whose numbering restarts under each heading. */
const RESTARTING = "# tech stack\n- 1.1 typescript\n- 1.2 one thing\n# coding\n- 1.1 tests\n- 1.2 one thing\n";

test("an item is identified by its file, the headings and parent items it sits under, and its number", () => {
  const root = project(RESTARTING);
  expect(snapshot(root).map((item) => `${item.path} ${item.number}`)).toEqual(["tech stack 1.1", "tech stack 1.2", "coding 1.1", "coding 1.2"]);
  expect(add(root, "specs/a.md", "1.2", "coding")).toBeUndefined();
  expect(entries(root)).toEqual([{ file: "specs/a.md", path: "coding", number: "1.2", hash: hash(["- 1.2 one thing"]) }]);
  expect(JSON.parse(read(join(root, FILE)) ?? "").specs[0].specPath).toBe("coding");
  expect(ls(root, false)).toContain("specs/a.md:1.2  added\n");
  expect(ls(root, true)).toContain("specs/a.md:1.2  unchanged\n");
  expect(locked(root)).toBe(1);
});

test("add and rm change only the one item identified, and need its path when its number repeats", () => {
  const root = project(RESTARTING);
  const ambiguous = 'specs/a.md 1.1 is ambiguous: give its path with --path, one of: "tech stack", "coding"';
  expect(add(root, "specs/a.md", "1.1")).toBe(ambiguous);
  expect(add(root, "specs/a.md", "1.1", "nowhere")).toBe("specs/a.md 1.1 (nowhere) is not in the specs");
  for (const path of ["tech stack", "coding"]) {
    expect(add(root, "specs/a.md", "1.1", path)).toBeUndefined();
  }
  expect(rm(root, "specs/a.md", "1.1")).toBe(ambiguous.replace("the specs", "specs.lock"));
  expect(rm(root, "specs/a.md", "1.1", "Coding")).toBeUndefined();
  expect(entries(root).map((item) => `${item.path} ${item.number}`)).toEqual(["tech stack 1.1"]);
  expect(rm(root, "specs/a.md", "1.1", "coding")).toBe("specs/a.md 1.1 (coding) is not in specs.lock");
});

test("an entry a lockfile holds without a path stands for the items of its file and number", () => {
  const root = project(RESTARTING);
  const legacy = (number: string, text: string) => ({ specFile: "specs/a.md", specNumber: number, specHash: hash([text]) });
  writeFileSync(join(root, FILE), JSON.stringify({ specs: [legacy("1.2", "- 1.2 one thing"), legacy("3", "- 3 gone"), { ...legacy("1.1", "x"), specPath: 1 }] }));
  expect(entries(root).map((item) => `${item.path} ${item.number}`)).toEqual(["tech stack 1.2", "coding 1.2", "undefined 3"]);
  // The item of tech stack holds the heading that follows it, so only that of coding is as the entry holds it.
  expect(locked(root)).toBe(1);
  expect(rm(root, "specs/a.md", "3")).toBeUndefined();
  expect(JSON.parse(read(join(root, FILE)) ?? "").specs.map((spec: { specPath: string }) => spec.specPath)).toEqual(["tech stack", "coding"]);
});
