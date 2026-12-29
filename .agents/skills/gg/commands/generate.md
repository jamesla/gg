# `gg generate`

generates the project's src from its specs, as the generate skill says, with an agent of the pi sdk; refuses while a spec is missing a bdd or specs are added or modified since they passed plan

## Usage

```
gg generate [options]
```

## Flags

| Flag | Type | Required | Description |
| ---- | ---- | -------- | ----------- |
| `--force` | boolean | No | generates even if specs are added or modified since they passed plan |
| `--verbose` | boolean | No | logs all output: also what the agent does and thinks, as it happens |

The [Global Flags](../SKILL.md#global-flags) apply too.

## Command Documentation Authority

You must treat only the arguments, flags, options, aliases, and defaults documented in this file and in the Global Flags as supported for this command.
You must not infer or invent additional command-line options.

---

Parent: [`gg`](gg.md)

[Skill Overview](../SKILL.md)
