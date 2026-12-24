# lint

creates a project-level claude skill called lint

## 1. requirements
- 1.1 checks only specs that have drifted via `gg state show`
- 1.2 checks contradictions against existing specs
- 1.3 checks for overlaps against existing specs
- 1.4 checks for wording that can be simplified
- 1.6 checks each spec 5 times
- 1.6 reports an item when at least 3 runs flag it
- 1.7 includes a hook that rejects output that does not match the schema in 2.1
- 1.8 outputs a suggestedFix only when the fix passes the checks in at least 4 runs
- 1.9 reruns a run that errors or whose output the hook in 1.7 rejects

## 2. output
- 2.1 outputs only a json array matching the following schema:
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
