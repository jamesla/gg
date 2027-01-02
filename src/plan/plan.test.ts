// spec: cli-plan-plan-1.1.1, cli-plan-plan-1.1.2, cli-plan-plan-1.2, cli-plan-plan-1.2.1, cli-plan-plan-1.3
// spec: cli-plan-plan-1.4, cli-plan-plan-1.5, cli-plan-plan-1.6
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Agent } from "../agent/agent.ts";
import { addItem, type Checker } from "../state/add.ts";
import { projectRows } from "../state/lock.ts";
import { plan, specErrors } from "./plan.ts";

const DEMO = "# demo\n\n## 1. requirements\n- 1.1 says hello\n\n## 2. evals\n- 2.1 says hello when asked\n";

function project(spec = DEMO): string {
  const root = mkdtempSync(join(tmpdir(), "gg-unit-plan-"));
  mkdirSync(join(root, "specs", "demo"), { recursive: true });
  writeFileSync(join(root, "specs", "demo", "demo.md"), spec);
  return root;
}

const pass: Checker = async () => ({ ok: true });

function agent(root: string, fail = false): Agent {
  return {
    async prompt() {
      writeFileSync(join(root, "specs.lock"), '{"specs": []}');
      if (fail) throw new Error("agent stopped");
      return "";
    },
    tokens: 0,
    transcript: [],
    dispose() {},
  };
}

async function run(root: string, check: Checker = pass, fail = false) {
  let out = "";
  const code = await plan(root, { check, agent: async () => agent(root, fail), write: (t) => (out += t) });
  return { code, out };
}

test("plans added items, then has their tests written", async () => {
  const root = project();
  const { code, out } = await run(root);
  expect(code).toBe(0);
  expect(out).toBe(
    [
      ">> updating specs",
      "   [+] specs/demo/demo.md 1 <planned>",
      "   [+] specs/demo/demo.md 1.1 <planned>",
      "   [+] specs/demo/demo.md 2 <planned>",
      "   [+] specs/demo/demo.md 2.1 <planned>",
      "<< 4 added, 0 modified, 0 removed, 0 rejected, 0 unchanged",
      "",
      ">> plan: success",
      "",
    ].join("\n"),
  );
  expect(projectRows(root).every((r) => r.state === "planned")).toBe(true);
  expect(readFileSync(join(root, "specs.lock"), "utf8")).not.toContain('{"specs": []}');
});

test("plans modified items and lists removed ones", async () => {
  const root = project();
  for (const n of ["1", "1.1", "2", "2.1"]) await addItem(root, "specs/demo/demo.md", n, { applied: true }, pass);
  writeFileSync(join(root, "specs", "demo", "demo.md"), "# demo\n\n## 1. requirements\n- 1.1 says hello loudly\n\n## 2. evals\n");
  const { out } = await run(root);
  expect(out).toContain("   [~] specs/demo/demo.md 1.1 <planned>\n   [-] specs/demo/demo.md 2.1 <removed>\n<< 0 added, 1 modified, 1 removed, 0 rejected, 2 unchanged");
});

test("halts on a rejected item", async () => {
  const root = project();
  const reject: Checker = async (item) => (item.number === "1.1" ? { ok: false, reason: "overlaps", suggestion: "drop it" } : { ok: true });
  const { code, out } = await run(root, reject);
  expect(code).toBe(1);
  expect(out).toContain("   [!] specs/demo/demo.md 1.1 <rejected>: overlaps\ngg: suggestion: drop it\n<< 1 added, 0 modified, 0 removed, 1 rejected, 2 unchanged\n\n>> plan: error\n");
  const quiet = await run(project(), async () => ({ ok: false, reason: "no" }));
  expect(quiet.out).not.toContain("suggestion");
});

test("rejects badly formatted and misnumbered spec files", async () => {
  const root = project();
  writeFileSync(join(root, "specs", "broken.md"), "# broken\n\n- says hello\n");
  const { code, out } = await run(root);
  expect(code).toBe(1);
  expect(out).toContain("gg: specs/broken.md does not match the feature format");
  expect(out).toContain("<< 0 added, 0 modified, 0 removed, 1 rejected, 0 unchanged");
  expect(projectRows(root).every((r) => r.state === "added")).toBe(true);
  const misnumbered = project("# demo\n\n## 1. requirements\n- 1.1 a\n- 1.3 b\n");
  expect(specErrors(misnumbered)).toEqual([{ file: "specs/demo/demo.md", number: "1.3", message: "is misnumbered: expected 1.2" }]);
  expect((await run(misnumbered)).out).toContain("   [!] specs/demo/demo.md 1.3 <rejected>: is misnumbered: expected 1.2");
});

test("reports an agent error while generating tests", async () => {
  const root = project();
  const { code, out } = await run(root, pass, true);
  expect(code).toBe(1);
  expect(out).toContain("gg: agent stopped\n<< 4 added, 0 modified, 0 removed, 0 rejected, 0 unchanged\n\n>> plan: error\n");
  expect(readFileSync(join(root, "specs.lock"), "utf8")).not.toContain('{"specs": []}');
  let out2 = "";
  let err2 = "";
  await plan(project(), { check: pass, agent: () => Promise.reject("no model"), write: (t) => (out2 += t), error: (t) => (err2 += t) });
  expect(err2).toBe("gg: no model\n");
  expect(out2).not.toContain("gg:");
});
