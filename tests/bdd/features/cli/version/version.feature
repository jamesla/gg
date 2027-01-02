Feature: version

  @cli-version-version-1.1
  Scenario: gg --version prints the current version from package.json
    Given a gg project
    When I run "gg --version"
    Then the command succeeds
    And the output shows the version in gg's package.json
