$ gg plan

gg will suggest the following fixes.

```
Fix actions are indicated with the following symbols:
  ~ replace
  - delete

  # specs/features/gg/plan.md 1.1 will be replaced
  ~ - 1.1 runs the claude plan skill non-interactively and reads it's json output
    -> - 1.1 runs the claude plan skill non-interactively and reads its json output

Accept? (y/n/a) y

  # specs/features/gg/plan.md 2.3 will be deleted

Accept? (y/n/a) n

Lint: 1 changed, 1 rejected, 12 previously passing (ignored).

Plan failed. Edit the rejected specs, then run gg plan again:

$ gg state ls

specs/features/gg/plan.md:2.3  modified

1 modified, 0 added, <n> planned, <n> removed, <n> applied
```

When there is nothing to fix:

```
$ gg plan

No fixes suggested. Specs pass plan.

Lint: 0 changed, 0 rejected, 14 previously passing (ignored).

$ gg state ls

0 modified, 0 added, <n> planned, <n> removed, <n> applied
```
