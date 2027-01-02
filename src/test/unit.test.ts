// spec: cli-test-test-1.1, cli-test-test-1.2, cli-test-test-3.3, cli-test-test-3.4
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseJunit, runUnit, specRefs, testFiles } from "./unit.ts";

function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "gg-unit-run-"));
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), content);
  }
  return root;
}

const PASS = '// spec: demo-demo-1.1\nimport { expect, test } from "bun:test";\ntest("passes", () => expect(1).toBe(1));\n';
const FAIL = '// spec: demo-demo-1.2, demo-demo-1.3\nimport { expect, test } from "bun:test";\ntest("fails & <breaks>", () => expect(1).toBe(2));\n';

test("finds test files, skipping dependencies and dot directories", () => {
  const root = project({ "src/a.test.ts": "", "tests/unit/b.spec.ts": "", "node_modules/x/c.test.ts": "", ".cache/d.test.ts": "", "src/e.ts": "" });
  expect(testFiles(root)).toEqual(["src/a.test.ts", "tests/unit/b.spec.ts"]);
});

test("reads spec references", () => {
  expect(specRefs(FAIL)).toEqual(["demo-demo-1.2", "demo-demo-1.3"]);
  expect(specRefs("// spec: a-b-1.1 (the first), \n")).toEqual(["a-b-1.1"]);
});

test("parses junit reports", () => {
  const xml = `<testsuites><testsuite>
    <testcase name="a &amp; b" />
    <testcase name="c"><failure type="E" message="bad&#10;&quot;x&quot; &lt;y&gt; &apos;z&apos;">trace</failure></testcase>
    <testcase name="d"><skipped /></testcase>
    <testcase name="e"><error /></testcase>
  </testsuite></testsuites>`;
  expect(parseJunit(xml)).toEqual({
    passed: 1,
    failed: [
      { name: "c", message: "bad\n\"x\" <y> 'z'" },
      { name: "e", message: "failed" },
    ],
  });
});

test("runs the project's unit tests with bun", async () => {
  const root = project({ "tests/unit/pass.test.ts": PASS, "tests/unit/fail.test.ts": FAIL });
  const all = await runUnit(root);
  expect(all).toMatchObject({ passed: 1, ok: false });
  expect(all.failed.map((f) => f.name)).toEqual(["fails & <breaks>"]);
  expect(await runUnit(root, new Set(["demo-demo-1.1"]))).toMatchObject({ passed: 1, failed: [], ok: true });
  expect(await runUnit(root, new Set(["none"]))).toMatchObject({ passed: 0, failed: [], ok: true });
}, 30_000);

test("reports a run that fails without a failing test", async () => {
  const root = project({ "tests/unit/broken.test.ts": 'throw new Error("cannot load");\n' });
  const result = await runUnit(root);
  expect(result.ok).toBe(false);
  expect(result.failed[0]!.name).toBe("bun test");
}, 30_000);
