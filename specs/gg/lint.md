# lint

creates a lint subcommand callable via `gg lint`

## 1. requirements
- 1.1 runs the claude lint skill non-interactively and reads it's json output
- 1.2 prompts the user to accept (y) or reject (n) each suggested change
- 1.3 applies accepted changes without claude
- 1.4 updates the lockfile via `gg state add`/`gg state rm`
- 1.5 adds an item to the lockfile when its replacement is accepted
- 1.6 removes every other item with a suggested change from the lockfile
- 1.7 adds every drifted item without a suggested change to the lockfile
- 1.8 includes hook to prevent lint skill from editing ./specs, ./src or ./test

## 2. output
- 2.1 writes nothing to stdout but the following format:
```
$ gg lint

gg will suggest the following fixes.
Fix actions are indicated with the following symbols:
  ~ replace
  - delete

  # specs/features/gg/lint.md 1.1 will be replaced
  ~ - 1.1 runs the claude lint skill non-interactively and reads it's json output
    -> - 1.1 runs the claude lint skill non-interactively and reads its json output

Accept? (y/n) y

  # specs/features/gg/lint.md 2.3 will be deleted

Accept? (y/n) n

Lint: 1 changed, 1 rejected, 12 previously passing (ignored).

When there is nothing to fix:

$ gg lint

No fixes suggested. Specs pass lint.

Lint: 0 changed, 0 rejected, 14 previously passing (ignored).
```
- 2.2 writes nothing to stderr unless lint fails

## 3. flags
- 3.1 (no flag)
  - Runs without suggesting fixes
- 3.2 --fix
  - 3.2.1 suggests fixes
- 3.3 --verbose
  - 3.3.1 logs all output, overriding 2.1 and 2.2

## 4. lint skill
- 4.1 checks only specs that have drifted via `gg state show`
- 4.2 checks contradictions against existing specs
- 4.3 checks for overlaps against existing specs
- 4.4 checks for wording that can be simplified
- 4.5 checks each spec 5 times
- 4.6 reports an item when at least 3 runs flag it
- 4.7 includes a hook that rejects output that does not match the schema in 4.10
- 4.8 outputs an item reported under 4.6 only when its suggestedFix passes the checks in at least 4 runs
- 4.9 reruns a run that errors or whose output the hook in 4.7 rejects

- 4.10 outputs only a json array matching the following schema:
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "LintFixes",
  "description": "Fixes suggested by lint. An empty array means PASS.",
  "type": "array",
  "items": {
    "type": "object",
    "additionalProperties": false,
    "required": ["specFile", "specNumber", "suggestedFix"],
    "properties": {
      "specFile": {
        "description": "Path of the spec file, relative to the project root, e.g. specs/features/gg/lint.md.",
        "type": "string",
        "pattern": "^specs/.+\\.md$"
      },
      "specNumber": {
        "description": "Number of the offending item within the file, e.g. 1.2.1.",
        "type": "string",
        "pattern": "^[0-9]+(\\.[0-9]+)*$"
      },
      "suggestedFix": {
        "description": "The line to replace the item with. Empty to delete the item.",
        "type": "string"
      }
    }
  }
}
```
