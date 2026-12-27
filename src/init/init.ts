// `gg init`: the files a gg project starts from. It only ever creates the files that are
// missing; what is already there is never overwritten.

import { existsSync } from "node:fs";
import { join } from "node:path";

import { CONFIG, CONFIG_FILE } from "../config/config";
import { create, scaffold } from "../scaffold/scaffold";

/** The spec file `gg init` creates, relative to the project root. */
export const SPECS_FILE = "specs/specs.md";

/** The content of the spec file `gg init` creates. */
export const SPECS = `# specs

## 1. requirements
# tech stack
- 1.1 written in rust
- 1.2 uses nix flakes for local development and build
- 1.3 bdds are written in gherkin
- 1.4 100% unit test coverage
- 1.5 src follows twelve-factor app principles
- 1.6 never implements scripts
- 1.7 skills follow the agentskills.io format, including evals
- 1.8 each eval consumes under 5000 tokens
- 1.9 skills use progressive disclosure
`;

/** The feature `gg init` scaffolds as a working example of a feature spec. */
export const BOARD = "board";

/** The spec of the example feature: the simplest possible trello board, in as few lines as it takes. */
export const BOARD_SPEC = `# board

the simplest possible trello board

## 1. requirements
- 1.1 shows lists of cards
- 1.2 adds, moves between lists and removes cards

## 2. evals
- 2.1 adds a card, moves it to another list and removes it
`;

/** The directory of the project's specs, relative to the project root. */
const SPECS_DIR = "specs";

/** Creates `file` of the project in `root` with `content` unless it is already there. Returns why it failed, if it did. */
function missing(root: string, file: string, content: string): string | undefined {
  return existsSync(join(root, file)) ? undefined : create(root, file, content);
}

/**
 * Initialises a gg project in `root`, creating only the components it is missing: its
 * specs, `specs/specs.md`; when it creates the specs directory, which then holds no
 * feature, the example feature, with `gg scaffold feature board`'s scaffolding, holding the
 * example's spec; and the project's config, `.gg.yaml`, at its root. Returns why it
 * failed, if it did.
 */
export function init(root: string): string | undefined {
  const featureless = !existsSync(join(root, SPECS_DIR));
  return (
    missing(root, SPECS_FILE, SPECS) ??
    (featureless ? scaffold(root, BOARD, BOARD_SPEC) : undefined) ??
    missing(root, CONFIG_FILE, CONFIG)
  );
}
