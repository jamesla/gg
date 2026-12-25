Feature: gg state rm

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.4 last
      """

  @state-rm-rm-1.1
  Scenario: gg state rm removes a spec from the lockfile
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state rm specs/a.md 1.1"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the lockfile locks the items:
      | specs/a.md | 1.2 |

  @state-rm-rm-1.1
  Scenario: gg state rm removes a spec the specs no longer have
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.4"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      """
    And I run "gg state rm specs/a.md 1.4"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |

  @state-rm-rm-1.1
  Scenario: gg state rm fails for a spec the lockfile does not hold
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state rm specs/a.md 1.2"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/a.md 1.2 is not in specs.lock"
    And the lockfile locks the items:
      | specs/a.md | 1.1 |

  @state-rm-rm-2.1
  Scenario: the evals have an eval removing a spec from the lockfile with gg state rm
    Then the eval harness has the eval "state-rm-rm-2.1" "can remove a spec from the lockfile via `gg state rm ...`"
    And the eval harness runs gg with the arguments "state rm specs/a.md 1.1"

  @state-rm-rm-2.1
  Scenario: the eval of gg state rm passes with the gg under test
    Then the eval harness's eval "state-rm-rm-2.1" passes with the gg under test

  @state-rm-rm-2.1
  Scenario: the eval of gg state rm fails with a gg that does not remove the spec
    Then the eval harness's eval "state-rm-rm-2.1" fails with a gg that does nothing
