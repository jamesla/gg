# release

git push changes and release a new version

## 1. requirements
- 1.1 creates a claude skill to release a new version
  - 1.1.1 git commits changes atomically bumping version in package.json each run
  - 1.1.2 creates a matching github tag/release for each version
- 1.2 never creates a branch
