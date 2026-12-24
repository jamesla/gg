# lint

creates a lint subcommand callable via `gg lint`

## 1. requirements
- 1.1 runs the claude lint skill non-interactively and reads it's json output
- 1.2 prompts the user to accept (y) or reject (n) each suggested change
- 1.3 applies accepted changes without claude
- 1.4 updates the lockfile via `gg state add`/`gg state rm`
- 1.5 adds an item to the lockfile when its replacement is accepted
- 1.6 removes every other item with a suggested change from the lockfile
- 1.7 adds every drifted item without a suggested change to the lockfile

## 2. output
- 2.1 writes nothing to stdout but the following format:
```
$ gg lint

gg will suggest the following fixes.
Fix actions are indicated with the following symbols:
  ~ replace
  - delete

  # specs/features/gg/lint.md 1.1 will be replaced
  ~ - 1.1 runs the claude lint skill non-interactively and reads it's json output
    -> - 1.1 runs the claude lint skill non-interactively and reads its json output

Accept? (y/n) y

  # specs/features/gg/lint.md 2.3 will be deleted

Accept? (y/n) n

Lint: 1 changed, 1 rejected, 12 previously passing (ignored).

When there is nothing to fix:

$ gg lint

No fixes suggested. Specs pass lint.

Lint: 0 changed, 0 rejected, 14 previously passing (ignored).
```
- 2.2 writes nothing to stderr unless lint fails

## 3. flags
- 3.1 (no flag)
  - Runs without suggesting fixes
- 3.2 --fix
  - 3.2.1 suggests fixes
- 3.3 --verbose
  - 3.3.1 logs all output, overriding 2.1 and 2.2
