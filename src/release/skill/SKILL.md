---
name: release
description: Pushes gg's changes and releases a new version - bumps package.json with bun pm version, commits atomically, tags and creates the GitHub release. Use when asked to release, cut or publish a new gg version.
---

<!-- spec: release-release-1.1, release-release-1.1.1, release-release-1.1.2, release-release-1.1.3, release-release-1.1.4, release-release-1.1.5, release-release-1.1.6, release-release-1.1.7 -->

# Release gg

gg uses semantic versioning (semver): `major.minor.patch`.

1. **Pick the bump.** `major` for breaking changes to commands, options or the lockfile; `minor` for new features; `patch` for fixes.
2. **Find bun.** If `bun` is not on the PATH, run every bun command below via `nix develop -c`, e.g. `nix develop -c bun pm version patch`.
3. **Bump the version** without tagging yet:
   ```
   bun pm version <major|minor|patch> --no-git-tag-version
   ```
   Then read the new version from `package.json`. **Stop** before committing, and report why, if the bump fails or the version is empty: abort the release rather than commit a broken version.
4. **Commit atomically.** One commit holding all the release's changes:
   ```
   git add -A
   git commit -m "release v<version>"
   ```
5. **Tag.** The git tag must match the `package.json` version exactly:
   ```
   git tag v<version>
   ```
   Check that they match: `test "v$(jq -r .version package.json)" = "$(git describe --tags --exact-match)"`.
6. **Push** the commit and the tag: `git push && git push --tags`.
7. **Create the GitHub release** for the tag, one per version:
   ```
   gh release create v<version> --generate-notes
   ```
