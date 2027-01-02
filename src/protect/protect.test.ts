// spec: cli-apply-apply-1.8, cli-plan-plan-1.3
import { expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keep, readOnly } from "./protect.ts";

test("makes a directory read-only, then restores it", () => {
  const dir = mkdtempSync(join(tmpdir(), "gg-unit-protect-"));
  const specs = join(dir, "specs");
  mkdirSync(join(specs, "a"), { recursive: true });
  writeFileSync(join(specs, "a", "a.md"), "x");
  const restore = readOnly(specs);
  expect(() => appendFileSync(join(specs, "a", "a.md"), "y")).toThrow();
  expect(() => writeFileSync(join(specs, "planted.md"), "y")).toThrow();
  restore();
  restore();
  appendFileSync(join(specs, "a", "a.md"), "y");
  expect(statSync(join(specs, "a")).mode & 0o200).toBe(0o200);
  readOnly(join(dir, "missing"))();
});

test("puts a file back as it was", () => {
  const dir = mkdtempSync(join(tmpdir(), "gg-unit-protect-"));
  const file = join(dir, "specs.lock");
  writeFileSync(file, "before");
  const restore = keep(file);
  writeFileSync(file, "after");
  restore();
  expect(readFileSync(file, "utf8")).toBe("before");
  const gone = join(dir, "new.lock");
  const undo = keep(gone);
  writeFileSync(gone, "x");
  undo();
  expect(existsSync(gone)).toBe(false);
  rmSync(dir, { recursive: true });
});
