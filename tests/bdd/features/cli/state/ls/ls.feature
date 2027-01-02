Feature: ls

  `gg state ls` shows each spec item's state against the lockfile.

  Background:
    Given a gg project
    And the file "specs/a/a.md" containing:
      """
      # a

      a feature in every state

      ## 1. requirements
      - 1.1 one thing
      - 1.2 another
      - 1.3 last
      - 1.4 gone soon
      """
    And the items of "specs/a/a.md" are planned
    And the item "1.1" of "specs/a/a.md" is applied
    And the file "specs/a/a.md" containing:
      """
      # a

      a feature in every state

      ## 1. requirements
      - 1.1 one thing
      - 1.2 another, reworded
      - 1.3 last
      - 1.5 new
      """

  @cli-state-ls-ls-1.1
  Scenario: gg state ls outputs each item's state against the lockfile
    When I run "gg state ls"
    Then the command succeeds
    And gg state ls --all lists "specs/a/a.md" "1.5" as added
    And gg state ls --all lists "specs/a/a.md" "1.2" as modified
    And gg state ls --all lists "specs/a/a.md" "1.3" as planned
    And gg state ls --all lists "specs/a/a.md" "1.4" as removed
    And gg state ls --all lists "specs/a/a.md" "1.1" as applied

  @cli-state-ls-ls-1.1
  Scenario: gg state ls shows each item's spec file, number and text
    When I run "gg state ls"
    Then the output has a line matching "^specs/a/a.md\s+1\.5\s+new$"
    And the output has a line matching "^specs/a/a.md\s+1\.2\s+another, reworded$"

  @cli-state-ls-ls-1.2
  Scenario: gg state ls hides applied items
    When I run "gg state ls"
    Then the command succeeds
    And the output does not contain "APPLIED"
    And the output has no line matching "^specs/a/a.md\s+1\.1\s"

  @cli-state-ls-ls-1.3
  Scenario: gg state ls outputs as per ./output.tpl
    When I run "gg state ls --all"
    Then the command succeeds
    And the output contains:
      """
      ADDED (1)
      SPEC
      """
    And the output shows "ADDED (1)" before "MODIFIED (1)"
    And the output shows "MODIFIED (1)" before "PLANNED ("
    And the output shows "PLANNED (" before "REMOVED (1)"
    And the output shows "REMOVED (1)" before "APPLIED ("
    And the output has a line matching "^SPEC\s+ITEM\s+TEXT$"
    And the output has a line matching "^specs/a/a.md\s+1\.4\s+-$"
    And the last line of the output matches "^1 modified, 1 added, \d+ planned, 1 removed, \d+ applied$"

  @cli-state-ls-ls-1.3
  Scenario: gg state ls cuts long item text with an ellipsis
    Given the file "specs/long/long.md" containing:
      """
      # long

      a feature with a long item

      ## 1. requirements
      - 1.1 runs bdds, evals and unit tests, streaming output as per the template and then summarising
      """
    When I run "gg state ls"
    Then the output has a line matching "^specs/long/long.md\s+1\.1\s+runs bdds, evals and unit tests, streaming output as per the…$"

  @cli-state-ls-ls-3.1 @cli-state-ls-ls-3.1.1
  Scenario: gg state ls --all shows all items including applied
    When I run "gg state ls --all"
    Then the command succeeds
    And the output contains "APPLIED ("
    And the output has a line matching "^specs/a/a.md\s+1\.1\s+one thing$"
    And the output has a line matching "^specs/a/a.md\s+1\.5\s+new$"
