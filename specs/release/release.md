# release

git push changes and release a new version

## 1. requirements
- 1.1 creates a claude skill to release a new version
  - 1.1.1 bump bun version via bun pm version
  - 1.1.2 git commits changes atomically
  - 1.1.3 creates a github tag/release for each version
  - 1.1.4 uses semantic versioning
  - 1.1.5 ensures git tag matches the bun/package.json version
