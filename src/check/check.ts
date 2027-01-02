// Has the model check a proposed spec item against the existing specs before it is added.
// spec: cli-state-add-add-1.1, cli-state-add-add-1.1.1, cli-state-add-add-1.1.2, cli-state-add-add-1.1.3
// spec: cli-state-add-add-1.1.5, cli-state-add-add-1.3, cli-state-add-add-1.4
import type { SpecItem } from "../specs/specs.ts";

export interface Verdict {
  ok: boolean;
  reason?: string;
  suggestion?: string;
}

export const CHECK_SYSTEM = `You check one proposed item of a project's specs before it is added to the project's lockfile.
The item must:
- not contradict an existing spec item
- not overlap with an existing spec item
- be worded in as few words as possible
- hold no more than one requirement
Reply with the single word \`passed\` when it meets every condition. Otherwise reply with two lines:
failed: <the reason, naming the existing item it clashes with by spec file and number>
suggestion: <the smallest change to the specs that would pass>`;

/** The prompt for one item: the item, then the existing specs, with the item's own line left out. */
export function checkPrompt(item: SpecItem, files: { file: string; content: string }[]): string {
  const existing = files
    .map(({ file, content }) => {
      const lines = content.split("\n").filter((_, i) => !(file === item.file && i + 1 === item.line));
      return `=== ${file}\n${lines.join("\n").trim()}`;
    })
    .join("\n\n");
  return `Proposed item ${item.number} of ${item.file}, under "${item.path}":

${item.text}

The existing specs:

${existing}`;
}

/** Reads the model's reply: `failed: <reason>` and an optional `suggestion: <change>` reject the item. */
export function parseVerdict(reply: string): Verdict {
  const lines = reply.split("\n").map((line) => line.trim());
  const failed = lines.find((line) => /^failed\b/i.test(line));
  if (failed === undefined) return { ok: true };
  const reason = failed.replace(/^failed\b:?\s*/i, "").trim() || "the item did not pass the check";
  const suggestion = lines.find((line) => /^suggestion\b/i.test(line))?.replace(/^suggestion\b:?\s*/i, "").trim();
  return suggestion ? { ok: false, reason, suggestion } : { ok: false, reason };
}
