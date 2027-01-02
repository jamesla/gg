# `gg plan`

plans the specs: checks each spec file's format and numbering, adds the items that drifted from the lockfile to it as gg state add does and removes the removed ones as gg state rm does, then has the bdd skill write the bdds, evals and step definitions of the planned specs

## Usage

```
gg plan [options]
```

## Flags

| Flag | Type | Required | Description |
| ---- | ---- | -------- | ----------- |
| `--verbose` | boolean | No | logs all output: also what the agent says, does and thinks, as it happens |

The [Global Flags](../SKILL.md#global-flags) apply too.

## Command Documentation Authority

You must treat only the arguments, flags, options, aliases, and defaults documented in this file and in the Global Flags as supported for this command.
You must not infer or invent additional command-line options.

---

Parent: [`gg`](gg.md)

[Skill Overview](../SKILL.md)
