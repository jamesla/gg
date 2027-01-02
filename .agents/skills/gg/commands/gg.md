# `gg`

spec driven development tool

## Usage

```
gg [options]
```

## Flags

| Flag | Type | Required | Description |
| ---- | ---- | -------- | ----------- |
| `-v`, `--version` | boolean | No | Show version number |

The [Global Flags](../SKILL.md#global-flags) apply too.

## Command Documentation Authority

You must treat only the arguments, flags, options, aliases, and defaults documented in this file and in the Global Flags as supported for this command.
You must not infer or invent additional command-line options.

## Subcommands

- [`apply`](apply.md) - implements the planned specs with the generate skill, which generates src from the specs, runs the evals, bdds and unit tests of the changed specs with gg test until they pass and builds the app; refuses while gg state ls lists added or modified specs
- [`auth`](auth.md) - authenticates the pi sdk to an inference provider: signs in to an anthropic subscription plan and stores the credentials securely, for gg's agent to use
- [`generate`](generate.md) - generates the project's src from its specs, as the generate skill says, with an agent of the pi sdk; refuses while specs are added or modified since they passed plan
- [`init`](init.md) - initialises a new gg project in a git repository, creating only what is missing: the specs in specs/specs.md, the board feature, a working example of a feature spec, when it creates the specs directory, the config .gg.yaml and CLAUDE.md, which tells other agents not to modify the source
- [`plan`](plan.md) - plans the specs: checks each spec file's format and numbering, adds the items that drifted from the lockfile to it as gg state add does and removes the removed ones as gg state rm does, then has the bdd skill write the bdds, evals and step definitions of the planned specs
- [`scaffold`](scaffold.md) - scaffolds new parts of a gg project
- [`skills`](skills.md) - Manage agent skill installations
- [`state`](state.md) - manages the state of the specs: the lockfile specs.lock
- [`test`](test.md) - runs the project's unit tests, bdds and evals, streaming their progress, then shows their results as a table, what failed, then a summary

---

[Skill Overview](../SKILL.md)
