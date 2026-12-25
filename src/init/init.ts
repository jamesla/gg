// `gg init`: the files a gg project starts from. It only ever creates files; what is
// already there is never overwritten.

import { create } from "../scaffold/scaffold";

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

/** Initialises a new gg project in `root`: creates its specs. Returns why it failed, if it did. */
export function init(root: string): string | undefined {
  return create(root, SPECS_FILE, SPECS);
}
