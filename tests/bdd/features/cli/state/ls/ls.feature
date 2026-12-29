Feature: gg state ls

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.4 last
      """

  @cli-state-ls-ls-1.1
  Scenario: gg state ls outputs each spec item's state against the lockfile
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.4 --applied"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 another
      - 1.3 new
      - 1.4 last
      """
    And I run "gg state ls"
    Then the exit code is 0
    And stderr is empty
    And stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  planned
      specs/a.md:1.2  modified
      specs/a.md:1.3  added

      1 modified, 1 added, 1 planned, 0 removed, 1 applied
      """

  @cli-state-ls-ls-1.1
  Scenario: gg state ls outputs every spec item as added when there is no lockfile
    When I run "gg state ls"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  added
      specs/a.md:1.2  added
      specs/a.md:1.4  added

      0 modified, 3 added, 0 planned, 0 removed, 0 applied
      """

  @cli-state-ls-ls-1.1
  Scenario: gg state ls aligns the states of the items of several spec files
    Given a file "specs/gg/state/state.md" containing:
      """
      # state
      - 1.1 one
      - 3.2.1 two
      """
    When I run "gg state ls"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1                 added
      specs/a.md:1.2                 added
      specs/a.md:1.4                 added
      specs/gg/state/state.md:1.1    added
      specs/gg/state/state.md:3.2.1  added

      0 modified, 5 added, 0 planned, 0 removed, 0 applied
      """

  @cli-state-ls-ls-1.1
  Scenario: gg state ls lists an item the lockfile holds and the specs no longer have as removed
    When I run "gg state add specs/a.md 1.1 --applied"
    And I run "gg state add specs/a.md 1.4 --applied"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    And I run "gg state ls"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.2  added
      specs/a.md:1.4  removed

      0 modified, 1 added, 0 planned, 1 removed, 1 applied
      """

  @cli-state-ls-ls-1.2
  Scenario: gg state ls lists only the added, modified, planned and removed items
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2 --applied"
    And I run "gg state add specs/a.md 1.4 --applied"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 another
      - 1.3 new
      """
    And I run "gg state ls"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  planned
      specs/a.md:1.2  modified
      specs/a.md:1.3  added
      specs/a.md:1.4  removed

      1 modified, 1 added, 1 planned, 1 removed, 0 applied
      """

  @cli-state-ls-ls-1.2
  Scenario: gg state ls only outputs the summary when every item is applied
    When I run "gg state add specs/a.md 1.1 --applied"
    And I run "gg state add specs/a.md 1.2 --applied"
    And I run "gg state add specs/a.md 1.4 --applied"
    And I run "gg state ls"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      0 modified, 0 added, 0 planned, 0 removed, 3 applied
      """

  @cli-state-ls-ls-3.1 @cli-state-ls-ls-3.1.1
  Scenario: gg state ls --all also shows the applied items, after the others
    When I run "gg state add specs/a.md 1.1 --applied"
    And I run "gg state add specs/a.md 1.2 --applied"
    And I run "gg state add specs/a.md 1.4"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 another
      - 1.3 new
      - 1.4 last
      """
    And I run "gg state ls --all"
    Then the exit code is 0
    And stderr is empty
    And stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.2  modified
      specs/a.md:1.3  added
      specs/a.md:1.4  planned

      specs/a.md:1.1  applied

      1 modified, 1 added, 1 planned, 0 removed, 1 applied
      """

  @cli-state-ls-ls-3.1 @cli-state-ls-ls-3.1.1
  Scenario: gg state ls --all shows every item as applied when a successful apply implemented them all
    When I run "gg state add specs/a.md 1.1 --applied"
    And I run "gg state add specs/a.md 1.2 --applied"
    And I run "gg state add specs/a.md 1.4 --applied"
    And I run "gg state ls --all"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  applied
      specs/a.md:1.2  applied
      specs/a.md:1.4  applied

      0 modified, 0 added, 0 planned, 0 removed, 3 applied
      """

  @cli-state-ls-ls-3.1
  Scenario: gg state ls takes no other flag
    When I run "gg state ls --nope"
    Then the exit code is 2
    And stdout is empty

  @cli-state-ls-ls-2.1
  Scenario: the evals have an eval listing the spec state
    Then the eval harness has the eval "cli-state-ls-ls-2.1" "can list spec state"
    And the eval harness runs gg with the arguments "state ls"

  @cli-state-ls-ls-2.2
  Scenario: the evals have an eval listing the spec state including applied
    Then the eval harness has the eval "cli-state-ls-ls-2.2" "can list spec state including applied"
    And the eval harness runs gg with the arguments "state ls --all"

  @cli-state-ls-ls-2.1 @cli-state-ls-ls-2.2
  Scenario Outline: the eval <id> of gg state ls passes with the gg under test
    Then the eval harness's eval "<id>" passes with the gg under test

    Examples:
      | id              |
      | cli-state-ls-ls-2.1 |
      | cli-state-ls-ls-2.2 |

  @cli-state-ls-ls-2.1 @cli-state-ls-ls-2.2
  Scenario Outline: the eval <id> of gg state ls fails with a gg that lists nothing
    Then the eval harness's eval "<id>" fails with a gg that does nothing

    Examples:
      | id              |
      | cli-state-ls-ls-2.1 |
      | cli-state-ls-ls-2.2 |
