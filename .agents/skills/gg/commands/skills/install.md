# `gg skills install`

Link packaged skills into agent directories; never removes existing links

## Usage

```
gg skills install [options]
```

## Flags

| Flag | Type | Required | Description |
| ---- | ---- | -------- | ----------- |
| `--agent` | string | No | Agent to link besides the shared .agents/skills folder, repeatable; ids are listed at https://crustjs.com/docs/modules/skills#supported-agents. Can be specified multiple times |
| `--all` | boolean | No | Install for every detected agent and every agent already holding a packaged skill, non-interactively |
| `--scope` | string | No | Skill scope (project or global) `[choices: project, global]` |
| `--skill` | string | No | Packaged skill name, repeatable. Can be specified multiple times |

The [Global Flags](../../SKILL.md#global-flags) apply too.

## Command Documentation Authority

You must treat only the arguments, flags, options, aliases, and defaults documented in this file and in the Global Flags as supported for this command.
You must not infer or invent additional command-line options.

---

Parent: [`gg skills`](../skills.md)

[Skill Overview](../../SKILL.md)
