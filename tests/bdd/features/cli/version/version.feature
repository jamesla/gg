Feature: version

  @cli-version-version-1.1 @cli-version-version-3.1
  Scenario: gg --version prints the current version from package.json
    When I run "gg --version"
    Then the exit code is 0
    And stdout mentions the version in the project's package.json
    And stderr is empty

  @cli-version-version-3.1
  Scenario: gg lists its --version option
    When I run "gg --help"
    Then the exit code is 0
    And stdout mentions "--version"

  @cli-version-version-2.1
  Scenario: the evals have an eval checking --version displays the current version
    Then the eval harness has the eval "cli-version-version-2.1" "checks --version displays the current version"
    And the eval harness runs gg with the arguments "--version"

  @cli-version-version-2.1
  Scenario: the eval of gg --version passes with the gg under test
    Then the eval harness's eval "cli-version-version-2.1" passes with the gg under test

  @cli-version-version-2.1
  Scenario: the eval of gg --version fails with a gg that does nothing
    Then the eval harness's eval "cli-version-version-2.1" fails with a gg that does nothing
