// spec: cli-apply-apply-1.1, cli-apply-apply-1.2, cli-apply-apply-1.3, cli-apply-apply-1.4, cli-apply-apply-1.5
// spec: cli-apply-apply-1.7, cli-apply-apply-1.8, cli-apply-apply-1.9, cli-apply-apply-1.10, cli-apply-apply-1.11
// spec: cli-apply-apply-1.12, cli-apply-apply-1.13, cli-apply-apply-3.1.1, cli-apply-apply-3.2.1, cli-apply-apply-3.3.1
import { expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Agent } from "../agent/agent.ts";
import { addItem, type Checker } from "../state/add.ts";
import { projectRows, readLock } from "../state/lock.ts";
import type { TestSummary } from "../test/test.ts";
import { apply, failuresOf, scopeOf, type ApplyOptions } from "./apply.ts";

const DEMO = "# demo\n\n## 1. requirements\n- 1.1 says hello\n\n## 2. evals\n- 2.1 says hello when asked\n";
const SUCCESS = "Generate: success. 1 specs generated, 2 files changed, 1 scenarios passed, 0 failed, 1 iterations.";
const FAILURE = "Generate: failure. 1 specs generated, 2 files changed, 0 scenarios passed, 1 failed, 3 iterations.";
const pass: Checker = async () => ({ ok: true });

async function project(): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), "gg-unit-apply-"));
  mkdirSync(join(root, "specs", "demo"), { recursive: true });
  writeFileSync(join(root, "specs", "demo", "demo.md"), DEMO);
  for (const n of ["1", "1.1", "2", "2.1"]) await addItem(root, "specs/demo/demo.md", n, {}, pass);
  return root;
}

const green: TestSummary = { ok: true, passed: 2, failed: 0, suites: [{ name: "bdd", ok: true, passed: 2, failed: 0, failures: [], stubbed: [] }] };
const red: TestSummary = { ok: false, passed: 0, failed: 1, suites: [{ name: "unit", ok: false, passed: 0, failed: 1, failures: ["  - says bye"], stubbed: [] }] };

interface Run {
  code: number;
  out: string;
  prompts: string[];
  tested: (Set<string> | undefined)[];
}

async function run(root: string, replies: string[], tests: TestSummary[] = [green], options: Partial<ApplyOptions> = {}, progressMs = 60_000, delay = 0, iterations?: number): Promise<Run> {
  let out = "";
  const prompts: string[] = [];
  const tested: (Set<string> | undefined)[] = [];
  const code = await apply(
    root,
    { force: false, verbose: false, fullRegressionSuite: false, ...options },
    {
      agent: async (onText, onVerbose) => {
        onVerbose?.("$ bash {}");
        return {
          async prompt(text: string) {
            prompts.push(text);
            if (delay) await new Promise((r) => setTimeout(r, delay));
            try {
              appendFileSync(join(root, "specs", "demo", "demo.md"), "- 9.9 planted\n");
            } catch {
              // specs are read-only while the agent works
            }
            const reply = replies.length > 1 ? replies.shift()! : replies[0]!;
            if (reply === "throw") throw new Error("model down");
            onText(reply);
            return reply;
          },
          tokens: 0,
          transcript: [],
          dispose() {},
        } as Agent;
      },
      test: async (ids) => {
        tested.push(ids);
        return tests.length > 1 ? tests.shift()! : tests[0]!;
      },
      check: pass,
      iterations,
      write: (t) => (out += t),
      progressMs,
    },
  );
  return { code, out, prompts, tested };
}

test("generates, tests and marks the planned items applied", async () => {
  const root = await project();
  const { code, out, prompts, tested } = await run(root, [`one step\n${SUCCESS}`]);
  expect(code).toBe(0);
  expect(out).toContain("⏺ one step\n");
  expect(out).not.toContain("Generate: success. 1 specs generated, 2 files changed, 1 scenarios");
  expect(out.trimEnd().split("\n").at(-1)).toBe("Generate: success. 1 specs generated, 2 files changed, 2 scenarios passed, 0 failed, 1 iterations.");
  expect(prompts).toHaveLength(4);
  expect(prompts[3]).toContain("demo-demo-1.1");
  expect([...tested[0]!]).toEqual(["demo-demo-1", "demo-demo-1.1", "demo-demo-2", "demo-demo-2.1"]);
  expect(projectRows(root).every((r) => r.state === "applied")).toBe(true);
  expect(readFileSync(join(root, "specs", "demo", "demo.md"), "utf8")).toBe(DEMO);
});

test("refuses to start while specs are added or modified, unless forced", async () => {
  const root = await project();
  writeFileSync(join(root, "specs", "demo", "demo.md"), DEMO.replace("says hello\n", "says hello loudly\n"));
  const refused = await run(root, [SUCCESS]);
  expect(refused.code).toBe(1);
  expect(refused.out).toContain("specs/demo/demo.md 1.1 is modified");
  expect(refused.prompts).toEqual([]);
  expect((await run(root, [SUCCESS], [green], { force: true, fullRegressionSuite: true, verbose: true })).tested).toEqual([undefined]);
});

test("reworks failing code, then gives up after three iterations", async () => {
  const root = await project();
  const { code, out, prompts } = await run(root, [SUCCESS], [red]);
  expect(code).toBe(1);
  expect(prompts.filter((p) => p.includes("says bye"))).toHaveLength(2);
  expect(out).toContain("Generate: failure.");
  expect(out).toContain("   tests still fail after 3 iterations:\n   - says bye");
  expect(projectRows(root).some((r) => r.state === "planned")).toBe(true);
  // spec: config-config-3.5
  const once = await run(await project(), [SUCCESS], [red], {}, 60_000, 0, 1);
  expect(once.out).toContain("   tests still fail after 1 iterations:");
  expect(once.out).toContain(" 1 iterations.");
  const fixed = await run(await project(), [SUCCESS], [red, green]);
  expect(fixed.code).toBe(0);
});

test("fails when the agent reports failure, blockers, or no summary", async () => {
  const blocked = await run(await project(), ["# blocker\nspecs/demo/demo.md:4 1.1 says hello\nwhy: cannot", FAILURE]);
  expect(blocked.code).toBe(1);
  expect(blocked.out).toContain("1 spec needs you before this can pass:\n\n1. specs/demo/demo.md 1.1\n   cannot");
  const silent = await run(await project(), ["done"]);
  expect(silent.code).toBe(1);
  expect(silent.out).toContain("the agent stopped without a summary");
  const silentRework = await run(await project(), [SUCCESS, SUCCESS, SUCCESS, SUCCESS, "done"], [red]);
  expect(silentRework.out).toContain("the agent stopped without a summary");
  const thrown = await run(await project(), ["throw"]);
  expect(thrown.code).toBe(1);
  expect(thrown.out).toContain("⏺ gg: model down");
  const odd = await apply(await project(), { force: false, verbose: false, fullRegressionSuite: false }, {
    agent: () => Promise.reject("no agent"),
    test: async () => green,
    check: pass,
    write: () => {},
    progressMs: 60_000,
  });
  expect(odd).toBe(1);
});

test("removes removed items' tests and lock entries on success", async () => {
  const root = await project();
  writeFileSync(join(root, "specs", "demo", "demo.md"), "# demo\n\n## 1. requirements\n- 1.1 says hello\n\n## 2. evals\n");
  mkdirSync(join(root, "tests", "evals"), { recursive: true });
  writeFileSync(join(root, "tests", "evals", "evals.json"), JSON.stringify({ evals: [{ id: 1, spec: "demo-demo-2.1", prompt: "p" }] }));
  const { code, prompts } = await run(root, [SUCCESS]);
  expect(code).toBe(0);
  expect(prompts.at(-1)).toContain("- demo-demo-2.1");
  expect(readLock(root).some((e) => e.specNumber === "2.1")).toBe(false);
  expect(readFileSync(join(root, "tests", "evals", "evals.json"), "utf8")).not.toContain("demo-demo-2.1");
});

test("gives progress updates while it works", async () => {
  const { out } = await run(await project(), [SUCCESS], [green], {}, 20, 30);
  expect(out).toContain("==============================\nprogress update\n==============================\n>> ");
  expect(out).toMatch(/>> .*no tests run yet/);
  const later = await run(await project(), [SUCCESS], [red, green], {}, 20, 30);
  expect(later.out).toMatch(/>> .*0 of 1 tests passing/);
});

test("scopes tests to the specs with planned or removed items", async () => {
  const root = await project();
  expect(scopeOf(root, [{ state: "removed", file: "specs/gone.md", number: "1.1", path: "gone", text: "-" }])).toEqual(new Set(["gone-1.1"]));
  expect(failuresOf(red)).toBe("# unit\n  - says bye");
});
