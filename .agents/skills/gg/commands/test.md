# `gg test`

runs the project's unit tests, bdds and evals, streaming their progress, then shows their results as a table, what failed, then a summary

## Usage

```
gg test [options]
```

## Flags

| Flag | Type | Required | Description |
| ---- | ---- | -------- | ----------- |
| `--bdd` | boolean | No | runs only the bdds |
| `--evals` | boolean | No | runs only the evals |
| `--spec` | string | No | used with a test type option, runs only that spec's tests, e.g. --bdd --spec specs/cli/plan/plan.md |
| `--unit` | boolean | No | runs only the unit tests |

The [Global Flags](../SKILL.md#global-flags) apply too.

## Command Documentation Authority

You must treat only the arguments, flags, options, aliases, and defaults documented in this file and in the Global Flags as supported for this command.
You must not infer or invent additional command-line options.

---

Parent: [`gg`](gg.md)

[Skill Overview](../SKILL.md)
