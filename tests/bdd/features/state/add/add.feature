Feature: gg state add

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.4 last
      """

  @state-add-add-1.1
  Scenario: gg state add adds a spec to the lockfile
    When I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.1"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |

  @state-add-add-1.1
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

  @state-add-add-1.1
  Scenario: gg state add fails for a spec that does not exist
    When I run "gg state add specs/a.md 1.3"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/a.md 1.3 is not in the specs"

  @state-add-add-1.1
  Scenario: gg state add needs the spec file and the number of the item to add
    When I run "gg state add specs/a.md"
    Then the exit code is 2
    And stdout is empty
    And the file "specs.lock" does not exist

  @state-add-add-2.1
  Scenario: the evals have an eval adding a spec to the lockfile with gg state add
    Then the eval harness has the eval "state-add-add-2.1" "can add a spec to lockfile via `gg state add ...`"
    And the eval harness runs gg with the arguments "state add specs/a.md 1.1"

  @state-add-add-2.1
  Scenario: the eval of gg state add passes with the gg under test
    Then the eval harness's eval "state-add-add-2.1" passes with the gg under test

  @state-add-add-2.1
  Scenario: the eval of gg state add fails with a gg that does not add the spec
    Then the eval harness's eval "state-add-add-2.1" fails with a gg that does nothing
