---
name: plan
description: Check the specs in specs/ for contradictions and overlaps, with each other and with gg's inbuilt specs, misnumbering, wording that can be simplified and feature specs that do not match the feature template. Returns a JSON array of suggested fixes; an empty array means PASS. Use when the user asks to plan, check, or review the specs.
allowed-tools: Read Glob Grep Agent Bash("${GG_BIN:-result/bin/gg}":*)
hooks:
  Stop:
    - hooks:
        - type: command
          command: '"${GG_BIN:-$CLAUDE_PROJECT_DIR/result/bin/gg}" hook plan-output'
          once: true
---

# plan

Check the project's specs and return the fixes they need. This skill is read-only: it suggests fixes and never edits specs.

## Input

- No argument: check every `specs/**/*.md`.
- With an argument (`$ARGUMENTS`): report findings only for that file or directory, but still read all specs so cross-file findings are caught.

## Drifted specs

`./specs.lock` holds the items that already passed plan, each with a hash of its text. Only items that have drifted from it are checked. Before anything else, from the project root, list them with the running gg:

```
"${GG_BIN:-result/bin/gg}" state ls
```

`$GG_BIN` is the gg binary running this skill, which gg sets; when it is not set, `result/bin/gg`. It prints one row per item that is not applied, `<spec file>:<number>` then its state, e.g. `specs/a.md:1.2  modified`, then a summary line counting each state. The rows whose state is `added` or `modified` have drifted: these are the **items to check**. The rows whose state is `planned` have passed plan and not changed since, those whose state is `removed` are gone from the specs, and the `applied` items have no row and are only counted in the summary: none of them is checked.

- If no row is `added` or `modified`, nothing has drifted: output `[]` and stop.
- If there is no gg binary to run, every item is an item to check.
- Do not work out hashes yourself and do not write the lockfile: `gg plan` updates it.

## Checks

Read every `specs/**/*.md` in full, then compare each item to check against every existing item, locked or not, within a file and across files, and against gg's inbuilt specs in [inbuilt.md](inbuilt.md): the conventions gg generates every project by, which hold wherever the project's specs are silent. Flag only items to check: a locked item has passed and is not flagged, and neither is an inbuilt spec.

- **Contradiction.** Two items contradict when both cannot be true or both cannot be implemented at once. An item to check contradicts gg's inbuilt specs when it cannot hold together with one of them, unless it says outright that it departs from it, e.g. `never implements scripts unless the human has specifically requested it`, or `writes logs to a file, not to stdout`: such an item overrides the inbuilt spec and is not flagged.
- **Overlap.** An item states, in whole or in part, what another item already states, or what gg's inbuilt specs already state: an item that only restates an inbuilt spec, e.g. `has 100% unit test coverage`, is an overlap, and its fix deletes it.
- **Simplification.** An item's wording can be made shorter or clearer without changing its meaning, e.g. redundant words.
- **Two behaviours.** Each item states one behaviour: flags an item that holds two behaviours, as one eval cannot show both, e.g. `- 1.4 prints the version and exits zero`. Its fix splits it into one item per behaviour: the item's line keeping its first behaviour, then a line for each other behaviour, numbered as the next free numbers of its section.
- **Misnumbering.** An item's number is already used by an earlier item of its file, is out of sequence, or does not start with the number of the section or item it sits under.
- **Format.** Every feature spec matches the format of the feature template in [feature.tpl](feature.tpl), where `<arg>` is the feature's name: a `# <name>` title, a one line summary, then the sections `## 1. requirements` and `## 2. evals`, each holding numbered items, and optionally `## 3. options`. Every spec file is a feature spec but `specs/specs.md`, the project's own specs. A feature spec holding an item to check is checked whole: flag the numbered heading or item where it departs from the template, e.g. `## 2. tests` for `## 2. evals`, with that line as the template has it as its fix. Flag only a line the file has: a departure no line of the file can be rewritten to fix, such as a missing section, is not flagged.

## Steps

1. **Run the checks 5 times.** Every item to check is checked in each of the 5 runs. Each run is given the items to check and is independent: it reads the specs afresh and does not see the findings of the other runs. Use one subagent per run when the Agent tool is available, otherwise make 5 separate passes. Each run lists the items it flags as `specFile` + `specNumber`.
2. **Vote.** Keep an item only when at least 3 of the 5 runs flag it. Drop the rest.
3. **Draft a fix** for each kept item: the line to replace the item with, several lines, one per item, to replace it with several items, or an empty string to delete the item.
4. **Check each fix 5 times.** In each run, read the specs with the fix in place of the item and run the checks on the replaced item (for a deletion: on the items it touched). A run passes when it flags nothing.
5. **Suggest a fix only when at least 4 of its 5 runs pass.** Otherwise redraft it and check it again, up to 3 drafts. An item with no passing fix is left out of the output.
6. **Retry where necessary.** A run that fails or returns nothing usable is run again, so every vote counts 5 runs. Output the schema hook rejects is corrected and returned again.
7. Return the result in the format below.

## Output

Your final message is the result and nothing else: one JSON array matching the schema in [schema.json](schema.json). No prose before or after it, no code fence.

- **PASS**: there are no fixes to suggest. Output `[]`.
- **FAIL**: anything else: one object per offending item:
  - `specFile`: path of the spec file, relative to the project root, e.g. `specs/features/gg/plan.md`
  - `specNumber`: number of the offending item within the file, e.g. `1.2.1`
  - `suggestedFix`: the line to replace the item with, or several lines joined with `\n`, one per item, to replace it with several items; empty to delete the item
  - `specPath`: the headings and parent items the item sits under, outermost first, joined with ` > `: each heading as its text without its `#`s, each parent item as its number, e.g. `plan > 1. requirements > 1.9` for item `1.9.1` under `- 1.9`, under `## 1. requirements`, under `# plan`. Give it whenever the file has more than one item of that number, e.g. when numbering restarts under each heading: gg applies the fix to that item only, never to another item of the same number.

A hook run by the gg binary validates the output against the schema: `gg plan` checks it itself, and a Stop hook does when claude runs the skill. If it rejects the output, it says why: fix the output and return it again.

## Rules

- Do not edit any file.
- One object per item, however many checks flag it.
- Each line of `suggestedFix` is written as the item is written in the file: same list marker, same indentation. It has several lines only to replace the item with several items, e.g. splitting an item that holds two behaviours.
- Keep item numbering stable: `suggestedFix` keeps the item's number, unless the item is misnumbered: then it is the item's line with the number it should have.
- For a contradiction or overlap, suggest a fix for the item that should change. Where it is not clear which item should win, flag both. Between an item to check and a locked item, or an inbuilt spec, the item to check is the one that changes.
- Do not add requirements the specs do not already state.
- An empty spec file is not a finding.
- Do not flag style alone (casing, punctuation) unless it makes the meaning unclear.
