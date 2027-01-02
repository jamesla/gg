// `gg init`: sets up a gg project, creating only the parts that are missing.
// spec: cli-init-init-1.1, cli-init-init-1.2, cli-init-init-1.3, cli-init-init-1.4, cli-init-init-1.5, config-config-1.1
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CONFIG_FILE, CONFIG_TEMPLATE } from "../config/config.ts";
import { scaffoldFeature } from "../scaffold/scaffold.ts";
import { specFiles } from "../specs/specs.ts";
import { CLAUDE_MD, SPECS_MD } from "../templates/templates.ts";

/** The simplest possible trello board: the feature a new project starts with. */
export const BOARD_SPEC = `# board

the simplest possible trello board

## 1. requirements
- 1.1 shows lists of cards
- 1.2 adds, moves between lists and deletes cards

## 2. evals
- 2.1 a card added to a list shows in that list
`;

/** True when `dir` or one of its parents is a git repository. */
export function inGitRepo(dir: string): boolean {
  let current = dir;
  for (;;) {
    if (existsSync(join(current, ".git"))) return true;
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

/** Initialises the project at `root`, returning the files it created. */
export function init(root: string): string[] {
  if (!inGitRepo(root)) throw new Error("not a git repository; run `git init` first, then `gg init`");
  const created: string[] = [];
  const create = (file: string, content: string) => {
    const full = join(root, file);
    if (existsSync(full)) return;
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
    created.push(file);
  };
  create(CONFIG_FILE, CONFIG_TEMPLATE);
  create("specs/specs.md", SPECS_MD);
  create("CLAUDE.md", CLAUDE_MD);
  if (!specFiles(root).some((file) => file !== "specs/specs.md")) {
    const board = scaffoldFeature(root, "board");
    writeFileSync(join(root, board), BOARD_SPEC);
    created.push(board);
  }
  return created;
}
