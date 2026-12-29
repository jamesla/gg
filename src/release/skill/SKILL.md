---
name: release
description: Release a new version of gg. Bumps the version with bun pm version, commits the changes in one atomic commit, tags it to match package.json, pushes it with git push and creates the GitHub release. Use when the user asks to release, publish or cut a new version.
---

# release

Releases a new version, numbered with [semantic versioning](https://semver.org) (`MAJOR.MINOR.PATCH`).

## Running bun

Run every `bun` command as is when bun is on the PATH (`command -v bun`). When bun is not on the PATH, run it through the project's nix shell instead: `nix develop -c bun ...`.

## Steps

1. Run `git status --porcelain` and `git log --oneline -1`. If there is nothing to commit and the last commit is already a release, stop and say so.
2. Choose the semantic versioning increment: `patch` for fixes, `minor` for new backwards compatible behaviour, `major` for breaking changes. Use `patch` unless the user or the changes call for another.
3. Bump the version via bun: `bun pm version <increment> --no-git-tag-version`. It writes the new version to `package.json` and changes nothing else. Read the new version back from `package.json`; it must be `MAJOR.MINOR.PATCH` and have no tag yet (`git tag --list v<version>`). If the version bump fails or the version is empty, stop before committing: say why, and commit, tag and push nothing.
4. Stage every change, `git add -A`, and make one commit holding the changes and the bump together: `git commit -m "release: v<version>"`, with a body summarising the changes. Never split it into several commits, never amend an earlier one.
5. Tag the commit with the version in `package.json`: `git tag -a v<version> -m "v<version>"`. Check the git tag matches the bun/package.json version: `git describe --exact-match HEAD` must print `v` followed by the `version` of `package.json`.
6. Push the commit and its tag to the branch's upstream: `git push --follow-tags`. If the push is rejected, stop and report it; never force push.
7. Create the GitHub release for the tag: `gh release create v<version> --title "v<version>" --generate-notes --verify-tag`.
8. Say the version released and the link `gh release create` printed, in one line.

If any step fails, stop, say which step failed and why, and leave the repository as it is for the user to resolve.
