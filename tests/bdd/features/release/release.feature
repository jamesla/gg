Feature: release

  @release-release-1.1
  Scenario: the project has a claude skill to release a new version
    Then the project has a skill called "release"
    And the skill "release" mentions "git push"

  @release-release-1.1.1
  Scenario: the release skill commits the changes atomically, bumping the version in package.json each run
    Then the project has a skill called "release"
    And the skill "release" mentions "package.json"
    And the skill "release" mentions "version"
    And the skill "release" mentions "git commit"

  @release-release-1.1.2
  Scenario: the release skill creates a matching github tag and release for each version
    Then the project has a skill called "release"
    And the skill "release" mentions "git tag"
    And the skill "release" mentions "gh release create"

  @release-release-1.2
  Scenario: the release skill never creates a branch
    Then the project has a skill called "release"
    And the skill "release" does not mention "git checkout -b"
    And the skill "release" does not mention "git switch -c"
    And the skill "release" does not mention "git branch "
