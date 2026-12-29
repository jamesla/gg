# state

creates a state subcommand callable via `gg state` used for managing spec state. inspired by terraform state

## 1. requirements
- 1.1 runs without an llm
- 1.2 maintains a lockfile called `./specs.lock`
- 1.3 the lockfile matches the schema described in `./schema.json.tpl`
- 1.4 an item is identified by its spec file, the headings and parent items it sits under, and its number
- 1.5 `gg state add` and `gg state rm` change only the one item identified
- 1.6 each item is in one state: added (not in the lockfile), modified (differs from the lockfile), planned (passed plan, not yet implemented in code), applied (implemented in code by a successful `gg apply`) or removed (in the lockfile, gone from the specs, its code not yet removed)
- 1.7 an applied item that is edited becomes modified, and planned once it passes plan again
