# state

creates a state subcommand callable via `gg state` used for managing spec state. inspired by terraform state

## 1. requirements
- 1.1 runs without an llm
- 1.2 maintains a lockfile called `./specs.lock`

## 2. lockfile
- 2.1 the lockfile matches the following schema:
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Lock file",
  "type": "object",
  "properties": {
    "specs": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "specFile": { "type": "string" },
          "specNumber": { "type": "string" },
          "specHash": { "type": "string" }
        },
        "required": ["specFile", "specNumber", "specHash"],
        "additionalProperties": false
      }
    }
  },
  "required": ["specs"],
  "additionalProperties": false
}
```

## 3. subcommands
- 3.1 add
  - 3.1.1 adds a spec to state lockfile
- 3.2 rm
  - 3.3.1 views lockfile and shows state vs specs as a table
- 3.3 show
  - 3.3.2 output lists only added and modified items, then a summary line, e.g. 5 modified, 2 added, 10 unchanged
  - 3.3.3 with the `--all` flag, output also lists unchanged items
