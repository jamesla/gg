# `gg apply`

plans and then generates: runs gg plan --fix when specs are added or modified, then the generate skill, which generates src from the specs, runs the evals, bdds and unit tests of the changed specs until they pass and builds the app; refuses while a spec is missing a bdd

## Usage

```
gg apply [options]
```

## Flags

| Flag | Type | Required | Description |
| ---- | ---- | -------- | ----------- |
| `--force` | boolean | No | generates even if plan changes are outstanding |
| `--full-regression-suite` | boolean | No | runs all tests, not only those of the changed specs (takes a long time) |
| `--verbose` | boolean | No | logs all output: also what the agent does and thinks, as it happens |

The [Global Flags](../SKILL.md#global-flags) apply too.

## Command Documentation Authority

You must treat only the arguments, flags, options, aliases, and defaults documented in this file and in the Global Flags as supported for this command.
You must not infer or invent additional command-line options.

---

Parent: [`gg`](gg.md)

[Skill Overview](../SKILL.md)
