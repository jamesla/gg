Feature: gg state add

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.4 last
      """

  @cli-state-add-add-1.1
  Scenario: gg state add adds a spec to the lockfile
    When I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.1"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |

  @cli-state-add-add-1.1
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

  @cli-state-add-add-1.1
  Scenario: gg state add fails for a spec that does not exist
    When I run "gg state add specs/a.md 1.3"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/a.md 1.3 is not in the specs"

  @cli-state-add-add-1.1
  Scenario: gg state add needs the spec file and the number of the item to add
    When I run "gg state add specs/a.md"
    Then the exit code is 2
    And stdout is empty
    And the file "specs.lock" does not exist

  @cli-state-add-add-2.1
  Scenario: the evals have an eval adding a spec to the lockfile with gg state add
    Then the eval harness has the eval "cli-state-add-add-2.1" "can add a spec to lockfile via `gg state add ...`"
    And the eval harness runs gg with the arguments "state add specs/a.md 1.1"

  @cli-state-add-add-2.1
  Scenario: the eval of gg state add passes with the gg under test
    Then the eval harness's eval "cli-state-add-add-2.1" passes with the gg under test

  @cli-state-add-add-2.1
  Scenario: the eval of gg state add fails with a gg that does not add the spec
    Then the eval harness's eval "cli-state-add-add-2.1" fails with a gg that does nothing

  @cli-state-add-add-1.2
  Scenario: gg state add refuses a number its file repeats without --path
    Given a file "specs/b.md" containing:
      """
      # stack
      - 1.1 typescript
      # coding
      - 1.1 tests
      """
    When I run "gg state add specs/b.md 1.1"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/b.md 1.1 is ambiguous: give its path with --path"
    And the file "specs.lock" does not exist

  @cli-state-add-add-1.2
  Scenario: gg state add adds a number its file does not repeat without --path
    When I run "gg state add specs/a.md 1.1"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |

  @cli-state-add-add-1.2 @cli-state-add-add-3.1
  Scenario: gg state add adds one item of a repeated number when --path is given
    Given a file "specs/b.md" containing:
      """
      # stack
      - 1.1 typescript
      # coding
      - 1.1 tests
      """
    When I run "gg state add specs/b.md 1.1 --path coding"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the lockfile locks the items under their paths:
      | specs/b.md | coding | 1.1 |

  @cli-state-add-add-3.1
  Scenario: gg state add fails when --path names no item of the number
    Given a file "specs/b.md" containing:
      """
      # stack
      - 1.1 typescript
      # coding
      - 1.1 tests
      """
    When I run "gg state add specs/b.md 1.1 --path docs"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/b.md 1.1 (docs) is not in the specs"
    And the file "specs.lock" does not exist

  @cli-state-add-add-3.1.1
  Scenario: gg state add --path names the headings and parent items the item sits under, joined with >
    Given a file "specs/b.md" containing:
      """
      # stack
      - 1.1 typescript
        - 1.1.1 strict
      # coding
      - 1.1 tests
        - 1.1.1 strict
      """
    When I run "gg state add specs/b.md 1.1.1 --path coding>1.1"
    Then the exit code is 0
    And the lockfile locks the items under their paths:
      | specs/b.md | coding > 1.1 | 1.1.1 |

  @cli-state-add-add-2.2
  Scenario: the evals have an eval adding one item of a repeated number with gg state add --path
    Then the eval harness has the eval "cli-state-add-add-2.2" "can add one item of a repeated number via `gg state add ... --path ...`, leaving the others unlocked"
    And the eval harness runs gg with the arguments "state add specs/a.md 1.1 --path coding"

  @cli-state-add-add-2.2
  Scenario: the eval of gg state add --path passes with the gg under test
    Then the eval harness's eval "cli-state-add-add-2.2" passes with the gg under test

  @cli-state-add-add-2.2
  Scenario: the eval of gg state add --path fails with a gg that does not add the item
    Then the eval harness's eval "cli-state-add-add-2.2" fails with a gg that does nothing

  @cli-state-add-add-2.3
  Scenario: the evals have an eval of gg state add failing on a repeated number without --path
    Then the eval harness has the eval "cli-state-add-add-2.3" "fails on a repeated number without `--path`"

  @cli-state-add-add-2.3
  Scenario: the eval of gg state add without --path passes with the gg under test
    Then the eval harness's eval "cli-state-add-add-2.3" passes with the gg under test

  @cli-state-add-add-2.3
  Scenario: the eval of gg state add without --path fails with a gg that does not refuse
    Then the eval harness's eval "cli-state-add-add-2.3" fails with a gg that does nothing

  @cli-state-add-add-1.1
  Scenario: gg state add adds a spec to the lockfile as planned
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state ls"
    Then the exit code is 0
    And stdout mentions "specs/a.md:1.1  planned"
    And stdout mentions "0 modified, 2 added, 1 planned, 0 removed, 0 applied"

  @cli-state-add-add-3.2 @cli-state-add-add-3.2.1
  Scenario: gg state add --applied marks the item applied instead of planned
    When I run "gg state add specs/a.md 1.1 --applied"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    When I run "gg state ls --all"
    Then stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.2  added
      specs/a.md:1.4  added

      specs/a.md:1.1  applied

      0 modified, 2 added, 0 planned, 0 removed, 1 applied
      """

  @cli-state-add-add-3.2 @cli-state-add-add-3.2.1
  Scenario: gg state add --applied changes only the one item identified
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.2 --applied"
    And I run "gg state ls --all"
    Then stdout mentions "specs/a.md:1.1  planned"
    And stdout mentions "specs/a.md:1.2  applied"

  @cli-state-add-add-3.2.1
  Scenario: gg state add --applied fails for a spec that does not exist
    When I run "gg state add specs/a.md 1.3 --applied"
    Then the exit code is 1
    And stderr mentions "specs/a.md 1.3 is not in the specs"

  @cli-state-add-add-2.4
  Scenario: the evals have an eval adding a spec as applied with gg state add --applied
    Then the eval harness has the eval "cli-state-add-add-2.4" "`gg state add ... --applied` makes `gg state ls --all` list the item as applied"
    And the eval harness runs gg with the arguments "state add specs/a.md 1.1 --applied"

  @cli-state-add-add-2.4
  Scenario: the eval of gg state add --applied passes with the gg under test
    Then the eval harness's eval "cli-state-add-add-2.4" passes with the gg under test

  @cli-state-add-add-2.4
  Scenario: the eval of gg state add --applied fails with a gg that does nothing
    Then the eval harness's eval "cli-state-add-add-2.4" fails with a gg that does nothing
