Feature: release

  gg's repository has a claude skill that pushes changes and releases a new version.

  @release-release-1.1
  Scenario: gg's repository has a claude skill to release a new version
    Then gg's repository has a claude skill to release a new version

  @release-release-1.1.1
  Scenario: the release skill bumps the version with bun pm version
    Then the release skill says "bun pm version"

  @release-release-1.1.2
  Scenario: the release skill commits the changes atomically
    Then the release skill says "git commit"
    And the release skill says "atomic"

  @release-release-1.1.3
  Scenario: the release skill creates a github tag and release for each version
    Then the release skill says "gh release create"
    And the release skill says "tag"

  @release-release-1.1.4
  Scenario: the release skill uses semantic versioning
    Then the release skill says one of "semantic versioning|semver"
    And the release skill says one of "major|minor|patch"

  @release-release-1.1.5
  Scenario: the release skill makes the git tag match the package.json version
    Then the release skill says "package.json"
    And the release skill says one of "matches|match"

  @release-release-1.1.6
  Scenario: the release skill runs bun via nix develop -c when bun is not on the PATH
    Then the release skill says "nix develop -c"

  @release-release-1.1.7
  Scenario: the release skill stops before committing when the version bump fails or is empty
    Then the release skill says one of "stop|abort"
    And the release skill says "empty"
