---
name: generate
description: Generate bdds and src from the specs in specs/, then run the bdds against src and loop until everything passes. Use when the user asks to generate, regenerate, or build the project from specs.
---

# generate

Flow: specs -> bdd -> src. The specs are the source of truth. This skill never edits `README.md` or anything under `specs/`.

## Conventions

These apply where the specs are silent. If a spec says otherwise, the spec wins.

- bdd format: Gherkin, one file per spec file at `tests/bdd/features/<spec-path>.feature`, mirroring the path of the spec file under `specs/` (`README.md` -> `readme.feature`)
- bdd runner: cucumber-rs, entry point `tests/bdd/main.rs` with `harness = false` in `Cargo.toml`
- run command: `nix develop -c cargo test`
- build command: `make build`
- evals command: `make evals`

## Steps

### 1. Read the specs

Read `README.md` and every `specs/**/*.md` in full. Build a list of every numbered item as `<spec-name>-<id>` (e.g. `build-make-build-1.1`), where `<spec-name>` is the spec path under `specs/` joined with `-`. If the specs contradict each other in a way that blocks generation, stop and tell the user to run `/lint`.

### 2. Generate bdds

- Write one `.feature` file per spec file.
- Tag each scenario with the spec item it covers, e.g. `@build-make-build-1.1`.
- Every item that describes observable behaviour gets at least one scenario.
- Items that cannot be tested as behaviour are not skipped silently: collect them for the final report.
- Scenarios describe behaviour seen from outside (commands run, output, exit codes, files produced), not implementation details.
- Remove scenarios whose spec item no longer exists.

### 3. Generate src

- Produce the project the specs describe (language, libraries, and build tooling come from the architecture spec).
- Before writing code against a third-party library, confirm the crate name and current API from its documentation rather than from memory.
- Write the step definitions in `tests/bdd/main.rs` so they drive the built binary.
- Update existing files in place; do not regenerate files that already satisfy the specs.

### 4. Run and loop

Run the bdds. On failure, read the output, fix, and rerun. Repeat until every scenario passes.

- Fix src first. Change a bdd only when it misrepresents its spec item.
- Never weaken, delete, or skip a scenario or an assertion to get a pass.
- Stop and report instead of continuing when the same failure survives three attempts, when a spec item cannot be satisfied, or when the tooling is missing (e.g. nix is not installed).

### 5. Build

Once every scenario passes, build the code. On failure, fix src and go back to step 4. Stop and report when the same build failure survives three attempts.

### 6. Evals

Once the build succeeds, run the evals. On failure, read the output, fix src, and go back to step 4. Repeat until `make evals` passes. Stop and report when the same evals failure survives three attempts.

### 7. Report

Report in messages, while you work and at the end. `gg generate` shows each message as a progress line, so:

- every message before the summary is one plain sentence on a single line, with no headings, lists or code fences
- blockers, spec items not covered and spec suggestions are each their own message
- the final message is only the summary line, not in a code fence

Before the summary, say in this order:

- the build result and where the build output is
- the evals result
- the scenarios passing out of the total
- each spec item not covered, with the reason
- each spec suggestion: the spec item to fix or add when the specs are wrong or incomplete
- each blocker: anything that stopped the loop

The last line of the report is this summary, with nothing after it:

```
Generate: <success|failure>. <n> specs generated, <n> files changed, <n> scenarios passed, <n> failed, <n> iterations.
```

- the result is `success` only when every scenario passes, `make build` succeeds and `make evals` passes, otherwise `failure`
- specs generated: the spec files whose bdds or src were written or updated in this run
- files changed: the files written or updated in this run
- scenarios passed and failed: the counts from the last run of the bdds
- an iteration is one run of the bdds
- the summary is also the last line when the skill stops early: the result is then `failure`
