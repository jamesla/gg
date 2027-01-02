// spec: cli-state-state-1.1, cli-state-state-1.2, cli-state-state-1.3, cli-state-state-1.4, cli-state-state-1.5
// spec: cli-state-add-add-1.1.4, cli-state-add-add-1.2, cli-state-add-add-1.3, cli-state-add-add-1.4, cli-state-add-add-3.1.1
// spec: cli-state-add-add-3.2.1, cli-state-rm-rm-1.1, cli-state-rm-rm-1.2, cli-state-rm-rm-3.1.1
// spec: cli-state-ls-ls-1.1, cli-state-ls-ls-1.2, cli-state-ls-ls-1.3, cli-state-ls-ls-3.1.1
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addItem, findItem, rejectionLines, type Checker } from "./add.ts";
import { projectRows, readLock, rowsOf, writeLock } from "./lock.ts";
import { cut, formatLs } from "./ls.ts";
import { removeItem } from "./rm.ts";

const DEMO = "# demo\n\n## 1. requirements\n- 1.1 says hello\n- 1.2 says goodbye\n\n## 2. evals\n- 2.1 says hello when asked\n";

function project(spec = DEMO): string {
  const root = mkdtempSync(join(tmpdir(), "gg-unit-state-"));
  mkdirSync(join(root, "specs", "demo"), { recursive: true });
  writeFileSync(join(root, "specs", "demo", "demo.md"), spec);
  return root;
}

const pass: Checker = async () => ({ ok: true });
const calls: string[] = [];
const counting: Checker = async (item) => {
  calls.push(item.number);
  return { ok: true };
};

test("reads no lock as empty and writes entries in the schema's key order", () => {
  const root = project();
  expect(readLock(root)).toEqual([]);
  writeLock(root, [{ specPath: "p", specNumber: "1", specHash: "h", specFile: "f", appliedHash: "h" }, { specFile: "g", specHash: "i", specNumber: "2", specPath: "q" }]);
  expect(readFileSync(join(root, "specs.lock"), "utf8")).toBe(
    `${JSON.stringify({ specs: [{ specFile: "f", specHash: "h", specNumber: "1", specPath: "p", appliedHash: "h" }, { specFile: "g", specHash: "i", specNumber: "2", specPath: "q" }] }, null, 2)}\n`,
  );
  writeFileSync(join(root, "specs.lock"), "{}");
  expect(readLock(root)).toEqual([]);
});

test("adds, applies, modifies and removes items", async () => {
  const root = project();
  expect(projectRows(root).every((r) => r.state === "added")).toBe(true);
  calls.length = 0;
  expect((await addItem(root, "specs/demo/demo.md", "1", {}, counting)).ok).toBe(true);
  expect(calls).toEqual([]);
  expect((await addItem(root, "specs/demo/demo.md", "1.1", {}, counting)).ok).toBe(true);
  expect(calls).toEqual(["1.1"]);
  expect((await addItem(root, "specs/demo/demo.md", "1.2", { applied: true }, pass)).ok).toBe(true);
  const state = (n: string) => projectRows(root).filter((r) => r.number === n).map((r) => r.state);
  expect(state("1.1")).toEqual(["planned"]);
  expect(state("1.2")).toEqual(["applied"]);
  // already checked: no second check, applied kept
  expect((await addItem(root, "specs/demo/demo.md", "1.2", {}, counting)).ok).toBe(true);
  expect(calls).toEqual(["1.1"]);
  expect(state("1.2")).toEqual(["applied"]);
  await addItem(root, "specs/demo/demo.md", "1.1", { applied: true }, counting);
  expect(state("1.1")).toEqual(["applied"]);
  writeFileSync(join(root, "specs", "demo", "demo.md"), DEMO.replace("says goodbye", "waves").replace("- 1.1 says hello\n", "- 1.1 says hello\n"));
  expect(state("1.2")).toEqual(["modified"]);
  writeFileSync(join(root, "specs", "demo", "demo.md"), "# demo\n\n## 1. requirements\n- 1.1 says hello\n");
  expect(state("1.2")).toEqual(["removed"]);
  expect(projectRows(root).find((r) => r.number === "1.2")!.text).toBe("-");
});

test("rejects misnumbered items with a suggestion, and items the check rejects", async () => {
  const root = project("# demo\n\n## 1. requirements\n- 1.1 a\n- 1.3 b\n");
  expect(await addItem(root, "specs/demo/demo.md", "1.3", {}, pass)).toMatchObject({ ok: false, reason: "1.3 is misnumbered", suggestion: "renumber 1.3 as 1.2" });
  const reject: Checker = async () => ({ ok: false, reason: "overlaps" });
  expect(await addItem(root, "specs/demo/demo.md", "1.1", {}, reject)).toMatchObject({ ok: false, reason: "overlaps" });
  expect((await addItem(root, "specs/demo/demo.md", "1.1", {}, async () => ({ ok: false }))) as any).toMatchObject({ reason: "rejected" });
  const suggest: Checker = async () => ({ ok: false, suggestion: "drop it" });
  expect(await addItem(root, "specs/demo/demo.md", "1.1", {}, suggest)).toMatchObject({ reason: "rejected", suggestion: "drop it" });
  expect(readLock(root)).toEqual([]);
  expect(rejectionLines("f.md", "1.1", { reason: "why" })).toEqual(["gg: f.md 1.1 why"]);
  expect(rejectionLines("f.md", "1.1", { reason: "why", suggestion: "fix" })).toEqual(["gg: f.md 1.1 why", "gg: suggestion: fix"]);
});

test("passes the checker every spec file", async () => {
  const root = project();
  let seen: string[] = [];
  await addItem(root, "specs/demo/demo.md", "1.1", {}, async (_item, files) => {
    seen = files.map((f) => f.file);
    return { ok: true };
  });
  expect(seen).toEqual(["specs/demo/demo.md"]);
});

test("finds an item by number and path", () => {
  const root = project("# demo\n\n## 1. a\n- 1.1 x\n\n## 1. b\n- 1.1 y\n");
  expect(() => findItem(root, "specs/none.md", "1.1")).toThrow("does not exist");
  expect(() => findItem(root, "specs/demo/demo.md", "9")).toThrow("has no item 9");
  expect(() => findItem(root, "specs/demo/demo.md", "9", "p")).toThrow("under 'p'");
  expect(() => findItem(root, "specs/demo/demo.md", "1.1")).toThrow("--path");
  expect(findItem(root, "specs/demo/demo.md", "1.1", "demo > 1. b").text).toBe("y");
});

test("removes one entry, refusing a repeated number without --path", async () => {
  const root = project();
  await addItem(root, "specs/demo/demo.md", "1.1", {}, pass);
  await addItem(root, "specs/demo/demo.md", "2.1", {}, pass);
  const entries = readLock(root);
  writeLock(root, [...entries, { ...entries[0]!, specPath: "demo > 1. needs" }]);
  expect(() => removeItem(root, "specs/demo/demo.md", "1.1")).toThrow("--path");
  expect(() => removeItem(root, "specs/demo/demo.md", "3.1")).toThrow("no entry");
  expect(() => removeItem(root, "specs/demo/demo.md", "3.1", "x")).toThrow("under 'x'");
  removeItem(root, "specs/demo/demo.md", "1.1", "demo > 1. needs");
  removeItem(root, "specs/demo/demo.md", "2.1");
  expect(readLock(root).map((e) => e.specNumber)).toEqual(["1.1"]);
  expect(existsSync(join(root, "specs.lock"))).toBe(true);
});

test("formats state ls as per its template", () => {
  const root = project();
  const rows = rowsOf(
    projectRows(root).map((r) => r.item!),
    [],
  );
  rows[1]!.state = "applied";
  rows[2]!.state = "modified";
  rows.push({ state: "removed", file: "specs/demo/demo.md", number: "1.4", path: "p", text: "-" });
  const out = formatLs(rows, false);
  expect(out).toContain("ADDED (3)\nSPEC                         ITEM   TEXT\nspecs/demo/demo.md           1      requirements\n");
  expect(out).not.toContain("APPLIED");
  expect(out.trimEnd().split("\n").at(-1)).toBe("1 modified, 3 added, 0 planned, 1 removed");
  const all = formatLs(rows, true);
  expect(all).toContain("APPLIED (1)");
  expect(all.trimEnd().split("\n").at(-1)).toBe("1 modified, 3 added, 0 planned, 1 removed, 1 applied");
  expect(formatLs([], false)).toBe("0 modified, 0 added, 0 planned, 0 removed\n");
  expect(cut("runs bdds, evals and unit tests, streaming output as per the template and then summarising")).toBe(
    "runs bdds, evals and unit tests, streaming output as per the…",
  );
  expect(cut("short")).toBe("short");
});
