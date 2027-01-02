// Reads numbered items out of a spec file, and states out of `gg state ls` output.

export interface Item {
  number: string;
  text: string;
  /** The headings and parent items the item sits under, joined with ` > `. */
  path: string;
}

const HEADING = /^##\s+(\d+)\.\s+(.*)$/;
const ITEM = /^(\s*)[-*]\s+(\d+(?:\.\d+)+)\s+(.*)$/;

export function itemsOf(content: string): Item[] {
  const lines = content.split("\n");
  const title = (lines.find((line) => line.startsWith("# ")) ?? "# ").slice(2).trim();
  const items: Item[] = [];
  let heading = "";
  const parents: { indent: number; number: string }[] = [];
  for (const line of lines) {
    const h = HEADING.exec(line);
    if (h) {
      heading = `${h[1]}. ${h[2]!.trim()}`;
      parents.length = 0;
      items.push({ number: h[1]!, text: h[2]!.trim(), path: title });
      continue;
    }
    const i = ITEM.exec(line);
    if (!i) continue;
    const indent = i[1]!.length;
    while (parents.length > 0 && parents[parents.length - 1]!.indent >= indent) parents.pop();
    const path = [title, heading, ...parents.map((p) => p.number)].filter((p) => p !== "").join(" > ");
    items.push({ number: i[2]!, text: i[3]!.trim(), path });
    parents.push({ indent, number: i[2]! });
  }
  return items;
}

export type State = "added" | "modified" | "planned" | "applied" | "removed";

export interface Row {
  state: State;
  spec: string;
  item: string;
  text: string;
}

const SECTION = /^(ADDED|MODIFIED|PLANNED|REMOVED|APPLIED)\s+\((\d+)\)\s*$/;

/** Parses the tables of `gg state ls` into rows. */
export function rowsOf(output: string): Row[] {
  const rows: Row[] = [];
  let state: State | undefined;
  for (const line of output.split("\n")) {
    const section = SECTION.exec(line.trim());
    if (section) {
      state = section[1]!.toLowerCase() as State;
      continue;
    }
    if (line.trim() === "") {
      state = undefined;
      continue;
    }
    if (!state || /^SPEC\s+ITEM\s+TEXT/.test(line.trim())) continue;
    const [spec = "", item = "", ...text] = line.trim().split(/\s+/);
    rows.push({ state, spec, item, text: text.join(" ") });
  }
  return rows;
}
