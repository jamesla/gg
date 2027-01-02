// `gg plan`: checks the spec files, adds drifted items to state via `gg state add`, then quietly has
// an agent write their bdds, evals and step definitions, streaming its output as per ./output.tpl.
// spec: cli-plan-plan-1.1, cli-plan-plan-1.1.1, cli-plan-plan-1.1.2, cli-plan-plan-1.2, cli-plan-plan-1.2.1
// spec: cli-plan-plan-1.3, cli-plan-plan-1.4, cli-plan-plan-1.5, cli-plan-plan-1.6, cli-plan-plan-3.1.1
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Agent } from "../agent/agent.ts";
import { keep, readOnly } from "../protect/protect.ts";
import { formatErrors, numberingErrors, parseSpec, specFiles } from "../specs/specs.ts";
import { addItem, type Checker } from "../state/add.ts";
import { LOCKFILE, projectRows } from "../state/lock.ts";
import { writeTests } from "../testgen/testgen.ts";

export interface PlanDeps {
  check: Checker;
  agent: () => Promise<Agent>;
  write: (text: string) => void;
  error?: (text: string) => void;
}

/** Why the spec files fail plan's checks: their format, then their numbering. */
export function specErrors(root: string): { file: string; number?: string; message: string }[] {
  const errors: { file: string; number?: string; message: string }[] = [];
  for (const file of specFiles(root)) {
    const content = readFileSync(join(root, file), "utf8");
    const format = formatErrors(content);
    if (format.length > 0) {
      errors.push({ file, message: `does not match the feature format: ${format.join("; ")}` });
      continue;
    }
    for (const e of numberingErrors(parseSpec(file, content))) {
      errors.push({ file, number: e.item.number, message: `is misnumbered: expected ${e.expected}` });
    }
  }
  return errors;
}

/** Runs plan, returning its exit code. Only ./output.tpl's lines go to `write`; reasons go to `error`. */
export async function plan(root: string, deps: PlanDeps): Promise<number> {
  const out = (line: string) => deps.write(`${line}\n`);
  const err = (line: string) => (deps.error ?? deps.write)(`gg: ${line}\n`);
  const finish = (summary: string, ok: boolean) => {
    out(summary);
    out("");
    out(ok ? ">> plan: success" : ">> plan: error");
    return ok ? 0 : 1;
  };
  out(">> updating specs");
  const errors = specErrors(root);
  if (errors.length > 0) {
    for (const e of errors) {
      if (e.number) out(`   [!] ${e.file} ${e.number} <rejected>: ${e.message}`);
      else err(`${e.file} ${e.message}`);
    }
    return finish(`<< 0 added, 0 modified, 0 removed, ${errors.length} rejected, 0 unchanged`, false);
  }
  const rows = projectRows(root);
  const drifted = rows.filter((r) => r.state === "added" || r.state === "modified");
  const removed = rows.filter((r) => r.state === "removed");
  const unchanged = rows.length - drifted.length - removed.length;
  let added = 0;
  let modified = 0;
  for (const [index, row] of drifted.entries()) {
    const sign = row.state === "added" ? "+" : "~";
    const result = await addItem(root, row.file, row.number, { path: row.path }, deps.check);
    if (!result.ok) {
      out(`   [!] ${row.file} ${row.number} <rejected>: ${result.reason}`);
      if (result.suggestion) err(`suggestion: ${result.suggestion}`);
      const left = drifted.length - index - 1;
      return finish(`<< ${added} added, ${modified} modified, 0 removed, 1 rejected, ${unchanged + left} unchanged`, false);
    }
    if (row.state === "added") added++;
    else modified++;
    out(`   [${sign}] ${row.file} ${row.number} <planned>`);
  }
  for (const row of removed) out(`   [-] ${row.file} ${row.number} <removed>`);
  const summary = `<< ${added} added, ${modified} modified, ${removed.length} removed, 0 rejected, ${unchanged} unchanged`;
  // The planned items' tests are written quietly, guarded so the agent cannot touch the specs or lockfile.
  const planned = projectRows(root)
    .filter((r) => r.state === "planned" && r.item)
    .map((r) => r.item!);
  const restoreSpecs = readOnly(join(root, "specs"));
  const restoreLock = keep(join(root, LOCKFILE));
  let agent: Agent | undefined;
  try {
    agent = await deps.agent();
    await writeTests(root, agent, planned, () => {});
  } catch (error) {
    err(error instanceof Error ? error.message : String(error));
    return finish(summary, false);
  } finally {
    agent?.dispose();
    restoreLock();
    restoreSpecs();
  }
  return finish(summary, true);
}
