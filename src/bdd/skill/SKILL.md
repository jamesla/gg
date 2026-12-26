---
name: bdd
description: Generate a Gherkin bdd from the specs for each spec file that no bdd covers, at the path that links it back to its spec. Use when specs have no bdd yet, before src is generated from them.
---

# bdd

Write a bdd for each spec listed under "Specs to cover" at the end of this prompt (or named in `$ARGUMENTS`). The specs are the source of truth: never edit anything under `specs/`, `src/` or `test/`.

## Naming

The bdd of `specs/<path>.md` is `tests/bdd/features/<path>.feature`, e.g. `specs/state/ls/ls.md` -> `tests/bdd/features/state/ls/ls.feature`. The path links each bdd back to the spec it covers. Write exactly that file for each spec, and no other file.

## Steps

1. Read each spec to cover in full, `specs/specs.md` for the project's tech stack, and the project's existing bdds, if any.
2. Name each numbered item `<spec-name>-<id>`, where `<spec-name>` is the spec's path under `specs/`, without `.md`, joined with `-`: item 1.2 of `specs/state/ls/ls.md` is `state-ls-ls-1.2`.
3. Write a Gherkin `Feature:` named after the spec's title.
4. Give every item that describes observable behaviour at least one `Scenario`, tagged with its item, e.g. `@state-ls-ls-1.2`.
5. Scenarios describe behaviour seen from outside: commands run, output, exit codes, files produced. Not implementation details.
6. Word steps as the existing bdds word the same step, so their step definitions are reused.

## Output

Once every bdd is written, say in one line which bdds you wrote, and each item that has no scenario because it describes no observable behaviour.
