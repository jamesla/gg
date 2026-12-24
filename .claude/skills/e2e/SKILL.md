---
name: e2e
description: Run the end-to-end test of gg, a full runthrough of creating a hello world app in a new temporary directory with gg init, gg scaffold, gg lint --fix and gg generate. Use when the user asks to run the e2e test, or to test gg end to end.
allowed-tools: Bash Read Write Edit
---

# e2e

A full runthrough of creating a hello world app with gg. The test passes only when every step succeeds.

`gg` below is the gg binary `make build` builds: `result/bin/gg` in this project. Note its absolute path before step 1, since the steps run in another directory. If the binary does not exist, stop and report that `make build` has to run first.

## Steps

Run the steps in order. Stop at the first step that fails: a command that exits with anything but 0, or a result that is not the one the step describes.

### 1. Create a temporary directory

Create a new temporary directory with `mktemp -d` and navigate into it. Every later step runs there, and nothing is written outside it.

### 2. Initialise gg

Run `gg init`. It creates `specs/specs.md`.

### 3. Add a feature

Run `gg scaffold feature my-new-feature`. It creates the feature's spec document under `specs/`.

### 4. Write the specs

Replace the placeholder items of the scaffolded document with the specs of a hello world app, e.g. `- 1.1 running the app prints "hello world"`. Keep the document's heading and its `## 1. requirements` section.

### 5. Lint the specs

Run `gg lint --fix` and resolve what it suggests: accept (`y`) each fix that keeps the meaning of the specs, reject (`n`) the others. Run it again until it suggests no fixes.

### 6. Generate the app

Run `gg generate` and ensure it is successful: it exits with 0 and its last line starts with `Generate: success.`.

Check the output against its format: only `⏺`-prefixed progress lines, then the summary line `Generate: success. <n> specs generated, <n> files changed, <n> scenarios passed, <n> failed, <n> iterations.` after an empty line. A progress line may wrap onto the lines that follow it. The step fails when the output holds any other line.

## Report

- each step with its result: passed, failed or not run
- for a failed step: the command, its exit code and its output
- the path of the temporary directory

The last line of the report is this summary, with nothing after it:

```
E2E: <success|failure>. <n> of 6 steps passed.
```
