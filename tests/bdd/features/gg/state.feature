Feature: gg state

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.4 last
      """

  @gg-state-1.1
  Scenario: gg state runs as code, without claude
    Given a fake claude whose lint output is:
      """
      []
      """
    When I run "gg state add specs/a.md 1.1"
    Then the exit code is 0
    When I run "gg state show"
    Then the exit code is 0
    When I run "gg state rm specs/a.md 1.1"
    Then the exit code is 0
    And claude was not run

  @gg-state-1.2
  Scenario: gg state keeps the lockfile ./specs.lock
    When I run "gg state add specs/a.md 1.1"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |

  @gg-state-2.1
  Scenario: the lockfile matches the lockfile schema
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    Then the exit code is 0
    And the lockfile matches the lockfile schema

  @gg-state-2.1
  Scenario: the lockfile still matches the lockfile schema when it holds no spec
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state rm specs/a.md 1.1"
    Then the exit code is 0
    And the file "specs.lock" contains:
      """
      {
        "specs": []
      }
      """

  @gg-state-3.1 @gg-state-3.1.1
  Scenario: gg state add adds a spec to the lockfile
    When I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.1"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |

  @gg-state-3.1 @gg-state-3.1.1
  Scenario: gg state add adds a spec as it is now, in place of what the lockfile held for it
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I remember the lockfile
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 another
      """
    And I run "gg state add specs/a.md 1.2"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
    And the specHash of "specs/a.md" item "1.1" has not changed
    And the specHash of "specs/a.md" item "1.2" has changed

  @gg-state-3.1 @gg-state-3.1.1
  Scenario: gg state add fails for a spec that does not exist
    When I run "gg state add specs/a.md 1.3"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/a.md 1.3 is not in the specs"

  @gg-state-3.2
  Scenario: gg state rm removes a spec from the lockfile
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state rm specs/a.md 1.1"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the lockfile locks the items:
      | specs/a.md | 1.2 |

  @gg-state-3.2
  Scenario: gg state rm fails for a spec the lockfile does not hold
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state rm specs/a.md 1.2"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/a.md 1.2 is not in specs.lock"
    And the lockfile locks the items:
      | specs/a.md | 1.1 |

  # the specs number show's table item 3.3.1 and list it under 3.2 rm
  @gg-state-3.3 @gg-state-3.3.1 @gg-state-3.3.2
  Scenario: gg state show shows the added and modified specs as a table, with a summary at the bottom
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.4"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 another
      - 1.3 new
      - 1.4 last
      """
    And I run "gg state show"
    Then the exit code is 0
    And stderr is empty
    And stdout is:
      """
      SPEC FILE   NUMBER  STATE
      specs/a.md  1.2     modified
      specs/a.md  1.3     added

      1 modified, 1 added, 2 unchanged
      """

  @gg-state-3.3 @gg-state-3.3.1 @gg-state-3.3.2
  Scenario: gg state show shows every spec as added when there is no lockfile
    When I run "gg state show"
    Then the exit code is 0
    And stdout is:
      """
      SPEC FILE   NUMBER  STATE
      specs/a.md  1.1     added
      specs/a.md  1.2     added
      specs/a.md  1.4     added

      0 modified, 3 added, 0 unchanged
      """

  @gg-state-3.3 @gg-state-3.3.2
  Scenario: gg state show only shows the summary when the lockfile holds every spec as it is
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.4"
    And I run "gg state show"
    Then the exit code is 0
    And stdout is:
      """
      SPEC FILE   NUMBER  STATE

      0 modified, 0 added, 3 unchanged
      """

  @gg-state-3.3 @gg-state-3.3.3
  Scenario: gg state show --all also shows the unchanged specs
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.4"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 another
      - 1.3 new
      - 1.4 last
      """
    And I run "gg state show --all"
    Then the exit code is 0
    And stderr is empty
    And stdout is:
      """
      SPEC FILE   NUMBER  STATE
      specs/a.md  1.2     modified
      specs/a.md  1.3     added

      specs/a.md  1.1     unchanged
      specs/a.md  1.4     unchanged

      1 modified, 1 added, 2 unchanged
      """

  @gg-state-3.3 @gg-state-3.3.3
  Scenario: gg state show --all shows every spec as unchanged when the lockfile holds them all as they are
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.4"
    And I run "gg state show --all"
    Then the exit code is 0
    And stdout is:
      """
      SPEC FILE   NUMBER  STATE

      specs/a.md  1.1     unchanged
      specs/a.md  1.2     unchanged
      specs/a.md  1.4     unchanged

      0 modified, 0 added, 3 unchanged
      """

  @gg-state-3.3 @gg-state-3.3.3
  Scenario: gg state show --all does not show a spec the lockfile holds and the specs no longer have
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.4"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      """
    And I run "gg state show --all"
    Then the exit code is 0
    And stdout is:
      """
      SPEC FILE   NUMBER  STATE

      specs/a.md  1.1     unchanged

      0 modified, 0 added, 1 unchanged
      """
