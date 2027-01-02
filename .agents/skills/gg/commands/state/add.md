# `gg state add`

adds a spec to the lockfile as planned, as the spec is now, changing only that item, once the model has checked it: it may not contradict or overlap an existing spec, be wordier than needed, be misnumbered or hold more than one requirement; gives the reason when it rejects it

## Usage

```
gg state add <spec-file> <spec-number> [options]
```

## Arguments

| Argument | Type | Required | Description |
| -------- | ---- | -------- | ----------- |
| `spec-file` | string | Yes | path of the spec file, relative to the project root |
| `spec-number` | string | Yes | number of the item within the file |

## Flags

| Flag | Type | Required | Description |
| ---- | ---- | -------- | ----------- |
| `--applied` | boolean | No | marks the item applied instead of planned |
| `--path` | string | No | the headings and parent items the item sits under, e.g. 'plan > 1. requirements > 1.9': needed when the file repeats its number |

The [Global Flags](../../SKILL.md#global-flags) apply too.

## Command Documentation Authority

You must treat only the arguments, flags, options, aliases, and defaults documented in this file and in the Global Flags as supported for this command.
You must not infer or invent additional command-line options.

---

Parent: [`gg state`](../state.md)

[Skill Overview](../../SKILL.md)
