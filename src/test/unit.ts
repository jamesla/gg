// The unit suite: the project's bun tests, run with the bun gg bundles.
// spec: cli-test-test-1.1, cli-test-test-1.2, cli-test-test-3.3, cli-test-test-3.4
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { bunCommand, bunEnv } from "../self/self.ts";

export interface UnitFailure {
  name: string;
  message: string;
}

export interface UnitResult {
  passed: number;
  failed: UnitFailure[];
  ok: boolean;
  ms: number;
}

const SKIP = new Set(["node_modules", ".git", "result", "coverage", "tmp", "target"]);
const TEST_FILE = /\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$/;

export function testFiles(root: string): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      if (SKIP.has(name) || name.startsWith(".")) continue;
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (TEST_FILE.test(name)) files.push(relative(root, full).split(sep).join("/"));
    }
  };
  walk(root);
  return files;
}

/** The spec item ids a file's `spec:` comments name. */
export function specRefs(content: string): string[] {
  const ids: string[] = [];
  for (const match of content.matchAll(/spec:\s*([^\n]*)/g)) {
    for (const id of match[1]!.split(",")) {
      const clean = id.trim().replace(/\s.*$/, "");
      if (clean !== "") ids.push(clean);
    }
  }
  return ids;
}

const unescape = (text: string) =>
  text
    .replaceAll("&#10;", "\n")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");

/** The passing and failing tests of a junit report. */
export function parseJunit(xml: string): { passed: number; failed: UnitFailure[] } {
  let passed = 0;
  const failed: UnitFailure[] = [];
  for (const match of xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const name = unescape(/\bname="([^"]*)"/.exec(match[1]!)?.[1] ?? "");
    const body = match[3] ?? "";
    if (/<skipped/.test(body)) continue;
    const failure = /<(?:failure|error)\b([^>]*)>/.exec(body);
    const message = failure ? /\bmessage="([^"]*)"/.exec(failure[1]!)?.[1] : undefined;
    if (failure) failed.push({ name, message: unescape(message ?? "failed").trim() });
    else passed++;
  }
  return { passed, failed };
}

function exec(command: string[], cwd: string, env: Record<string, string>): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(command[0]!, command.slice(1), { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("close", (code) => resolve({ code, output }));
  });
}

/** Runs the unit tests naming any of `ids` in a `spec:` comment, or all of them without `ids`. */
export async function runUnit(root: string, ids?: Set<string>): Promise<UnitResult> {
  const start = Date.now();
  const files = testFiles(root).filter(
    (file) => !ids || specRefs(readFileSync(join(root, file), "utf8")).some((id) => ids.has(id)),
  );
  if (files.length === 0) return { passed: 0, failed: [], ok: true, ms: Date.now() - start };
  const dir = mkdtempSync(join(tmpdir(), "gg-unit-unit-"));
  const report = join(dir, "junit.xml");
  try {
    const run = await exec(
      [...bunCommand(), "test", ...files.map((f) => `./${f}`), "--reporter=junit", `--reporter-outfile=${report}`],
      root,
      bunEnv(),
    );
    const { passed, failed } = existsSync(report) ? parseJunit(readFileSync(report, "utf8")) : { passed: 0, failed: [] };
    if (run.code !== 0 && failed.length === 0) {
      const tail = run.output.trim().split("\n").slice(-8).join("\n");
      failed.push({ name: "bun test", message: tail || `exited ${run.code}` });
    }
    return { passed, failed, ok: run.code === 0 && failed.length === 0, ms: Date.now() - start };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
