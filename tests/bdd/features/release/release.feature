Feature: release

  @release-release-1.1
  Scenario: the project has a claude skill to release a new version
    Then the project has a skill called "release"
    And the skill "release" mentions "git push"

  @release-release-1.1.1
  Scenario: the release skill bumps the version via bun pm version
    Then the project has a skill called "release"
    And the skill "release" mentions "bun pm version"
    And the skill "release" mentions "package.json"

  @release-release-1.1.2
  Scenario: the release skill commits the changes atomically
    Then the project has a skill called "release"
    And the skill "release" mentions "git commit"
    And the skill "release" mentions "one commit holding the changes and the bump together"

  @release-release-1.1.3
  Scenario: the release skill creates a github tag and release for each version
    Then the project has a skill called "release"
    And the skill "release" mentions "git tag"
    And the skill "release" mentions "gh release create"

  @release-release-1.1.4
  Scenario: the release skill uses semantic versioning
    Then the project has a skill called "release"
    And the skill "release" mentions "semantic versioning"
    And the skill "release" mentions "MAJOR.MINOR.PATCH"

  @release-release-1.1.5
  Scenario: the release skill ensures the git tag matches the bun/package.json version
    Then the project has a skill called "release"
    And the skill "release" mentions "Check the git tag matches the bun/package.json version"

  @release-release-1.1.6
  Scenario: the release skill runs bun via nix develop when bun is not on the PATH
    Then the project has a skill called "release"
    And the skill "release" mentions "nix develop -c"
    And the skill "release" mentions "bun is not on the PATH"

  @release-release-1.1.7
  Scenario: the release skill stops before committing when the version bump fails or the version is empty
    Then the project has a skill called "release"
    And the skill "release" mentions "stop before committing"
    And the skill "release" mentions "the version bump fails"
    And the skill "release" mentions "the version is empty"
