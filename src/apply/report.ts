// Reads what gg apply's agent reports, and writes apply's output as per ./output.tpl and
// ./failure-output.tpl.
// spec: cli-apply-apply-1.5, cli-apply-apply-1.10
export interface Summary {
  ok: boolean;
  specs: number;
  files: number;
  passed: number;
  failed: number;
  iterations: number;
}

const SUMMARY =
  /Generate: (success|failure)\. (\d+) specs? generated, (\d+) files? changed, (\d+) scenarios? passed, (\d+) failed, (\d+) iterations?\./;

export function parseSummary(text: string): Summary | undefined {
  const m = SUMMARY.exec(text);
  if (!m) return undefined;
  return {
    ok: m[1] === "success",
    specs: Number(m[2]),
    files: Number(m[3]),
    passed: Number(m[4]),
    failed: Number(m[5]),
    iterations: Number(m[6]),
  };
}

export function formatSummary(s: Summary): string {
  return `Generate: ${s.ok ? "success" : "failure"}. ${s.specs} specs generated, ${s.files} files changed, ${s.passed} scenarios passed, ${s.failed} failed, ${s.iterations} iterations.`;
}

export interface Blocker {
  /** The spec items involved, e.g. `specs/plan/plan.md 1.9`. */
  items: string[];
  /** The explanation lines: why, what is failing. */
  lines: string[];
}

const BLOCKER = /^#\s*(conflict|unsatisfiable|blocker)\s*$/i;
const ITEM_LINE = /^(\S+\.md):\d+\s+(\d+(?:\.\d+)*)\b/;

export function isBlocker(text: string): boolean {
  return BLOCKER.test(text.trim().split("\n")[0] ?? "");
}

/** Reads a blocker message: a `# <kind>` heading, a line per spec item, then `why:` and `failing:`. */
export function parseBlocker(text: string): Blocker {
  const items: string[] = [];
  const lines: string[] = [];
  for (const raw of text.trim().split("\n").slice(1)) {
    const line = raw.trim();
    if (line === "") continue;
    const item = ITEM_LINE.exec(line);
    if (item) items.push(`${item[1]} ${item[2]}`);
    else lines.push(line.replace(/^why:\s*/i, ""));
  }
  return { items, lines };
}

/** The part of the failure output that tells the user which specs need them. */
export function formatBlockers(blockers: Blocker[]): string[] {
  if (blockers.length === 0) return [];
  const n = blockers.length;
  const out = [`${n} ${n === 1 ? "spec needs" : "specs need"} you before this can pass:`, ""];
  blockers.forEach((b, i) => {
    out.push(`${i + 1}. ${b.items.length > 0 ? b.items.join(" and ") : "gg apply"}`);
    for (const line of b.lines) out.push(`   ${line}`);
    out.push("");
  });
  out.push("Then run `gg plan` and `gg apply`.");
  return out;
}

/** The ⏺ lines of an agent message, leaving out its summary line. */
export function messageLines(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !SUMMARY.test(l) && !l.startsWith("Generate:"))
    .map((l) => (l.startsWith(">> ") ? l : `⏺ ${l}`));
}
