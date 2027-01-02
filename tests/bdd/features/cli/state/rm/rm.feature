Feature: rm

  `gg state rm` removes a spec item from the lockfile.

  Background:
    Given a gg project
    And the file "specs/dup/dup.md" containing:
      """
      # dup

      a feature whose heading is renamed

      ## 1. requirements
      - 1.1 says hello
      - 1.2 says goodbye
      """
    And the items of "specs/dup/dup.md" are planned
    And the file "specs/dup/dup.md" containing:
      """
      # dup

      a feature whose heading is renamed

      ## 1. needs
      - 1.1 says hello
      - 1.2 says goodbye
      """
    And the item "1.1" of "specs/dup/dup.md" is planned

  @cli-state-rm-rm-1.1
  Scenario: gg state rm removes an item from the lockfile
    When I run "gg state rm specs/dup/dup.md 1.2"
    Then the command succeeds
    And specs.lock has no entry for "specs/dup/dup.md" "1.2"

  @cli-state-rm-rm-1.2
  Scenario: gg state rm refuses a number its file repeats without --path
    Given I note the content of "specs.lock"
    When I run "gg state rm specs/dup/dup.md 1.1"
    Then the command fails
    And the output contains "--path"
    And the file "specs.lock" is unchanged

  @cli-state-rm-rm-1.2 @cli-state-rm-rm-3.1.1
  Scenario: gg state rm --path removes the one item under the named headings
    When I run "gg state rm specs/dup/dup.md 1.1 --path 'dup > 1. requirements'"
    Then the command succeeds
    And specs.lock has no entry for "specs/dup/dup.md" "1.1" under "dup > 1. requirements"
    And specs.lock has an entry for "specs/dup/dup.md" "1.1" under "dup > 1. needs"

  @cli-state-rm-rm-3.1 @cli-state-rm-rm-3.1.1
  Scenario: gg state rm --path names the parent items an item sits under
    Given the file "specs/nest/nest.md" containing:
      """
      # nest

      a feature with nested items

      ## 1. requirements
      - 1.1 says hello
        - 1.1.1 in english
      - 1.2 says goodbye
      """
    And the items of "specs/nest/nest.md" are planned
    When I run "gg state rm specs/nest/nest.md 1.1.1 --path 'nest > 1. requirements > 1.1'"
    Then the command succeeds
    And specs.lock has no entry for "specs/nest/nest.md" "1.1.1"
    And specs.lock has an entry for "specs/nest/nest.md" "1.1" under "nest > 1. requirements"
