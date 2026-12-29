---
name: release
description: Release a new version of gg. Commits the changes in one atomic commit that bumps the version in package.json, tags it, pushes it with git push and creates the matching GitHub release. Use when the user asks to release, publish or cut a new version.
---

# release

Releases a new version from the current branch. Never creates, switches to or deletes a branch: everything happens on the branch that is checked out.

## Steps

1. Run `git status --porcelain` and `git log --oneline -1`. If there is nothing to commit and the last commit is already a release, stop and say so.
2. Read `version` from `package.json` and bump it: a patch bump by default, minor or major only when the user asks. The new version must not have a tag yet (`git tag --list v<version>`).
3. Write the new version to `package.json`, changing nothing else in it.
4. Stage every change, `git add -A`, and make one commit holding the changes and the bump together: `git commit -m "release: v<version>"`, with a body summarising the changes. Never split it into several commits, never amend an earlier one.
5. Tag the commit: `git tag -a v<version> -m "v<version>"`.
6. Push the commit and its tag to the branch's upstream: `git push --follow-tags`. If the push is rejected, stop and report it; never force push.
7. Create the matching GitHub release: `gh release create v<version> --title "v<version>" --generate-notes --verify-tag`.
8. Say the version released and the link `gh release create` printed, in one line.

If any step fails, stop, say which step failed and why, and leave the repository as it is for the user to resolve.
