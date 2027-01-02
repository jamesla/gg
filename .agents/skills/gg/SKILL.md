---
name: gg
description: spec driven development tool
---

# gg

spec driven development tool

You should use this skill when you need accurate help with `gg` commands, including command selection, syntax, arguments, flags, defaults, and subcommands.

## How to Use This Skill

1. You must find the command that best matches the user's task from the Command Reference below.
2. You must check the `Type` column before suggesting execution: `runnable` and `runnable, group` commands can be executed, while `group` commands are organizational only.
3. You should read only the linked file or files you need from `commands/`.
4. You must read a command's file before answering a command-specific question or suggesting that command.
5. You must treat the command file, with the Global Flags below, as the source of truth for usage, arguments, flags, aliases, and defaults.
6. If a flag, argument, alias, or default is not documented there, you must say it is not documented instead of guessing.

## Command Reference

You should use this table to locate the command file you need.

| Command | Type | Description | Documentation |
| ------- | ---- | ----------- | ------------- |
| `gg` | runnable, group | spec driven development tool | [commands/gg.md](commands/gg.md) |
| `gg apply` | runnable | implements the planned specs with the generate skill, which generates src from the specs, runs the evals, bdds and unit tests of the changed specs with gg test until they pass and builds the app; refuses while gg state ls lists added or modified specs | [commands/apply.md](commands/apply.md) |
| `gg auth` | runnable | authenticates the pi sdk to an inference provider: signs in to an anthropic subscription plan and stores the credentials securely, for gg's agent to use | [commands/auth.md](commands/auth.md) |
| `gg generate` | runnable | generates the project's src from its specs, as the generate skill says, with an agent of the pi sdk; refuses while specs are added or modified since they passed plan | [commands/generate.md](commands/generate.md) |
| `gg init` | runnable | initialises a new gg project in a git repository, creating only what is missing: the specs in specs/specs.md, the board feature, a working example of a feature spec, when it creates the specs directory, the config .gg.yaml and CLAUDE.md, which tells other agents not to modify the source | [commands/init.md](commands/init.md) |
| `gg plan` | runnable | plans the specs: checks each spec file's format and numbering, adds the items that drifted from the lockfile to it as gg state add does and removes the removed ones as gg state rm does, then has the bdd skill write the bdds, evals and step definitions of the planned specs | [commands/plan.md](commands/plan.md) |
| `gg scaffold` | runnable, group | scaffolds new parts of a gg project | [commands/scaffold.md](commands/scaffold.md) |
| `gg scaffold feature` | runnable | scaffolds a new feature: creates the document specs/<arg>/<arg>.md, from the feature template, to write the feature's specs in | [commands/scaffold/feature.md](commands/scaffold/feature.md) |
| `gg skills` | group | Manage agent skill installations | [commands/skills.md](commands/skills.md) |
| `gg skills install` | runnable | Link packaged skills into agent directories; never removes existing links | [commands/skills/install.md](commands/skills/install.md) |
| `gg skills repair` | runnable | Repair installed skill links | [commands/skills/repair.md](commands/skills/repair.md) |
| `gg skills uninstall` | runnable | Remove installed skill links | [commands/skills/uninstall.md](commands/skills/uninstall.md) |
| `gg state` | runnable, group | manages the state of the specs: the lockfile specs.lock | [commands/state.md](commands/state.md) |
| `gg state add` | runnable | adds a spec to the lockfile as planned, as the spec is now, changing only that item, once the model has checked it: it may not contradict or overlap an existing spec, be wordier than needed, be misnumbered or hold more than one requirement; gives the reason when it rejects it | [commands/state/add.md](commands/state/add.md) |
| `gg state ls` | runnable | lists each spec item's state against the lockfile, as a table of its spec file, number and text grouped by state: the added, modified, planned and removed items, then a summary | [commands/state/ls.md](commands/state/ls.md) |
| `gg state rm` | runnable | removes a spec from the lockfile, changing only that item | [commands/state/rm.md](commands/state/rm.md) |
| `gg test` | runnable | runs the project's unit tests, bdds and evals, streaming their progress, then shows their results as a table, what failed, then a summary | [commands/test.md](commands/test.md) |

## Global Flags

Every runnable command above also accepts these flags.

| Flag | Type | Required | Description |
| ---- | ---- | -------- | ----------- |
| `-h`, `--help` | boolean | No | Show help |

## Usage

The root command is directly executable. You should see [gg](commands/gg.md) for usage details.
