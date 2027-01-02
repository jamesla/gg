// `gg state ls`: each spec item's state against the lockfile, as per ./output.tpl.
// spec: cli-state-ls-ls-1.1, cli-state-ls-ls-1.2, cli-state-ls-ls-1.3, cli-state-ls-ls-3.1.1
import type { Row, State } from "./lock.ts";

const SECTIONS: State[] = ["added", "modified", "planned", "removed", "applied"];
const SUMMARY: State[] = ["modified", "added", "planned", "removed", "applied"];
export const TEXT_WIDTH = 60;

export function cut(text: string, width = TEXT_WIDTH): string {
  return text.length > width ? `${text.slice(0, width).trimEnd()}…` : text;
}

export function formatLs(rows: Row[], all: boolean): string {
  const shown = SECTIONS.filter((state) => all || state !== "applied");
  const visible = rows.filter((row) => shown.includes(row.state));
  const specWidth = Math.max(29, ...visible.map((r) => r.file.length + 2));
  const itemWidth = Math.max(7, ...visible.map((r) => r.number.length + 2));
  const out: string[] = [];
  for (const state of shown) {
    const section = visible.filter((row) => row.state === state);
    if (section.length === 0) continue;
    out.push(`${state.toUpperCase()} (${section.length})`);
    out.push(`${"SPEC".padEnd(specWidth)}${"ITEM".padEnd(itemWidth)}TEXT`);
    for (const row of section) out.push(`${row.file.padEnd(specWidth)}${row.number.padEnd(itemWidth)}${cut(row.text)}`);
    out.push("");
  }
  const counts = SUMMARY.filter((state) => shown.includes(state)).map(
    (state) => `${rows.filter((row) => row.state === state).length} ${state}`,
  );
  out.push(counts.join(", "));
  return `${out.join("\n")}\n`;
}
