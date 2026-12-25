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
