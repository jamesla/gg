# `gg state`

manages the state of the specs: the lockfile specs.lock

## Usage

```
gg state [options]
```

The [Global Flags](../SKILL.md#global-flags) apply too.

## Command Documentation Authority

You must treat only the arguments, flags, options, aliases, and defaults documented in this file and in the Global Flags as supported for this command.
You must not infer or invent additional command-line options.

## Subcommands

- [`add`](state/add.md) - adds a spec to the lockfile as planned, as the spec is now, changing only that item, once the model has checked it: it may not contradict or overlap an existing spec, be wordier than needed, be misnumbered or hold more than one requirement; gives the reason when it rejects it
- [`ls`](state/ls.md) - lists each spec item's state against the lockfile, as a table of its spec file, number and text grouped by state: the added, modified, planned and removed items, then a summary
- [`rm`](state/rm.md) - removes a spec from the lockfile, changing only that item

---

Parent: [`gg`](gg.md)

[Skill Overview](../SKILL.md)
