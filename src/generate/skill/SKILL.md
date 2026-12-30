---
name: generate
description: Generate src from the specs in specs/ and their bdds, run the evals, bdds and unit tests and loop until they pass, then build the app. Use when the user asks to generate, regenerate, or build the project from specs.
---

# generate

Flow: specs -> bdd -> src. The specs are the source of truth. This skill never edits anything under `specs/`, but may update the project `README.md`.

## Conventions

These apply where the specs are silent. If a spec says otherwise, the spec wins.

- bdds: Gherkin, one file per spec file at `tests/bdd/features/<spec-path>.feature`, mirroring the path of the spec file under `specs/`; `gg plan` generates them before this skill runs
- test command: `make test`, which runs the evals, bdds and unit tests
- build command: `make build`
- coding guidelines, for all generated code:
  - 100% unit test coverage
  - src follows twelve-factor app principles: config from environment variables, logs to stdout
  - never implements scripts unless the human has specifically requested it (no `.sh`, `.py` or other script files, nor files starting with `#!`)
  - all code lives in `./src`
  - unit tests, bdds and evals run only through `gg test`
  - each feature lives in its own `./src` folder with its tests, e.g. `src/greet/greet.ts` and `src/greet/greet.test.ts`, and entry files (e.g. `index.ts`) only wire features together
  - `README.md` fully documents the system, in enough detail that the project could be open sourced
  - never implements options not listed in a feature's options section
  - skills follow the agentskills.io format and use progressive disclosure; a skill has evals only for its spec's eval items, each naming its item in its `spec` field (e.g. `cli-test-test-2.1`); a skill whose spec has no eval items needs no evals
  - each eval stays within the configured token limit: `eval_tokens` in `.gg.yaml`, 5000 when it sets none
  - never uses the claude code cli
  - evals and bdds run against stubbed endpoints, never real ones; an eval or bdd whose result depends on how a stubbed endpoint would really behave (e.g. what a model generates) is marked: a bdd scenario with the tag `@stubbed`, an eval item by ending its text with ` # stubbed`
  - src and unit tests that implement a spec item reference it in a comment by the id its bdd uses, e.g. `spec: cli-plan-plan-1.21`, several ids comma separated; never reference an item that is neither in the specs nor in the `Items to remove` section

## Steps

### 1. Read the specs

Read `README.md` and every `specs/**/*.md` in full, and the bdd of each. Build a list of every numbered item as `<spec-name>-<id>` (e.g. `state-ls-ls-1.2`), where `<spec-name>` is the spec path under `specs/` joined with `-`. If the specs contradict each other in a way that blocks generation, stop and tell the user to run `gg plan`.

### 2. Check the bdds

- Each scenario is tagged with the spec item it covers, e.g. `@state-ls-ls-1.2`.
- Items that cannot be tested as behaviour are not skipped silently: collect them for the final report.
- Change a scenario only when it misrepresents its spec item, and remove scenarios whose spec item no longer exists.

### 3. Generate src

- Produce the project the specs describe (language, libraries, and build tooling come from the architecture spec).
- Before writing code against a third-party library, confirm the package name and current API from its documentation rather than from memory.
- Write the step definitions of the bdds so they drive the built app.
- Update existing files in place; do not regenerate files that already satisfy the specs.
- Update the project `README.md` when it no longer documents what the specs describe, such as a new command, flag or behaviour.
- For each item the `Items to remove` section at the end of the prompt lists, if any, remove the src, unit tests and bdd scenarios that reference only it, and its references from those that also reference other items, so that no file references it.

### 4. Test and loop

Run the evals, bdds and unit tests. On failure, read the output, fix src, rebuild if necessary, and rerun. Repeat until every test passes.

- Run only the tests the `Tests to run` section at the end of the prompt names: those of the changed specs, unless it asks for the full regression suite.

- Fix src first. Change a bdd only when it misrepresents its spec item.
- Never weaken, delete, or skip a scenario, a test or an assertion to get a pass.
- Stop and report instead of continuing when the same failure survives three attempts, when a spec item cannot be satisfied, or when the tooling is missing (e.g. nix is not installed).

### 5. Build

Once every test passes, build the app. On failure, fix src and go back to step 4. Stop and report when the same build failure survives three attempts.

### 6. Report

Report in messages, while you work and at the end. gg shows each message as a progress line, so:

- every message before the summary is one plain sentence on a single line, with no headings, lists or code fences, except the blockers reported on failure
- blockers, spec items not covered and spec suggestions are each their own message
- the final message is only the summary line, not in a code fence
- when gg asks for a progress overview, which it does every 5 minutes, answer with one line starting with `>> ` that says how far along you are, e.g. `>> making good progress, code is built 5/185 evals are passing, eta around 17 minutes.`, then carry on where you left off

Before the summary, say in this order:

- the build result and where the build output is
- the evals result
- the scenarios passing out of the total
- each spec item not covered, with the reason
- each spec suggestion: the spec item to fix or add when the specs are wrong or incomplete
- each blocker: anything that stopped the loop

On failure, say each blocker as one message of several lines, which gg shows after the progress lines: a heading naming the kind of blocker (`# conflict` for spec items that cannot all be satisfied, `# unsatisfiable` for one that cannot be satisfied, `# blocker` for anything else), a line per spec item involved as `<spec-file>:<line> <number> <item text>`, then `why: <reason>` and `failing: <bdd file>: <scenario name>` (or `failing: none`). For example:

```
# conflict
specs/plan/plan.md:14 1.9 locks every item that passes plan, including unchanged ones
specs/state/ls/ls.md:9 1.3 lists an item as added until `gg state add` is run for it
why: 1.9 locks items without `gg state add`, so 1.3 can never list them as added.
failing: tests/bdd/features/state/ls/ls.feature: gg state ls lists added items
```

The last line of the report is this summary, with nothing after it:

```
Generate: <success|failure>. <n> specs generated, <n> files changed, <n> scenarios passed, <n> failed, <n> iterations.
```

- the result is `success` only when every test passes and the build succeeds, otherwise `failure`
- specs generated: the spec files whose src was written or updated in this run
- files changed: the files written or updated in this run
- scenarios passed and failed: the counts from the last run of the bdds
- an iteration is one run of the tests
- the summary is also the last line when the skill stops early: the result is then `failure`
