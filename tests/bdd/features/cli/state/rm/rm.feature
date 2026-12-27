Feature: gg state rm

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.4 last
      """

  @cli-state-rm-rm-1.1
  Scenario: gg state rm removes a spec from the lockfile
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state rm specs/a.md 1.1"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the lockfile locks the items:
      | specs/a.md | 1.2 |

  @cli-state-rm-rm-1.1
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

  @cli-state-rm-rm-1.1
  Scenario: gg state rm fails for a spec the lockfile does not hold
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state rm specs/a.md 1.2"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/a.md 1.2 is not in specs.lock"
    And the lockfile locks the items:
      | specs/a.md | 1.1 |

  @cli-state-rm-rm-2.1
  Scenario: the evals have an eval removing a spec from the lockfile with gg state rm
    Then the eval harness has the eval "cli-state-rm-rm-2.1" "can remove a spec from the lockfile via `gg state rm ...`"
    And the eval harness runs gg with the arguments "state rm specs/a.md 1.1"

  @cli-state-rm-rm-2.1
  Scenario: the eval of gg state rm passes with the gg under test
    Then the eval harness's eval "cli-state-rm-rm-2.1" passes with the gg under test

  @cli-state-rm-rm-2.1
  Scenario: the eval of gg state rm fails with a gg that does not remove the spec
    Then the eval harness's eval "cli-state-rm-rm-2.1" fails with a gg that does nothing

  @cli-state-rm-rm-1.2
  Scenario: gg state rm refuses a number its file repeats without --path
    Given a file "specs/b.md" containing:
      """
      # stack
      - 1.1 typescript
      # coding
      - 1.1 tests
      """
    When I run "gg state add specs/b.md 1.1 --path stack"
    And I run "gg state add specs/b.md 1.1 --path coding"
    And I remember the lockfile
    And I run "gg state rm specs/b.md 1.1"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/b.md 1.1 is ambiguous: give its path with --path"
    And the lockfile is as I remembered it

  @cli-state-rm-rm-1.2 @cli-state-rm-rm-3.1
  Scenario: gg state rm removes one item of a repeated number when --path is given
    Given a file "specs/b.md" containing:
      """
      # stack
      - 1.1 typescript
      # coding
      - 1.1 tests
      """
    When I run "gg state add specs/b.md 1.1 --path stack"
    And I run "gg state add specs/b.md 1.1 --path coding"
    And I run "gg state rm specs/b.md 1.1 --path stack"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the lockfile locks the items under their paths:
      | specs/b.md | coding | 1.1 |

  @cli-state-rm-rm-3.1
  Scenario: gg state rm fails when --path names no item the lockfile holds
    Given a file "specs/b.md" containing:
      """
      # stack
      - 1.1 typescript
      # coding
      - 1.1 tests
      """
    When I run "gg state add specs/b.md 1.1 --path stack"
    And I remember the lockfile
    And I run "gg state rm specs/b.md 1.1 --path coding"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/b.md 1.1 (coding) is not in specs.lock"
    And the lockfile is as I remembered it

  @cli-state-rm-rm-3.1.1
  Scenario: gg state rm --path names the headings and parent items the item sits under, joined with >
    Given a file "specs/b.md" containing:
      """
      # stack
      - 1.1 typescript
        - 1.1.1 strict
      # coding
      - 1.1 tests
        - 1.1.1 strict
      """
    When I run "gg state add specs/b.md 1.1.1 --path stack>1.1"
    And I run "gg state add specs/b.md 1.1.1 --path coding>1.1"
    And I run "gg state rm specs/b.md 1.1.1 --path stack>1.1"
    Then the exit code is 0
    And the lockfile locks the items under their paths:
      | specs/b.md | coding > 1.1 | 1.1.1 |

  @cli-state-rm-rm-2.2
  Scenario: the evals have an eval removing one item of a repeated number with gg state rm --path
    Then the eval harness has the eval "cli-state-rm-rm-2.2" "can remove one item of a repeated number via `gg state rm ... --path ...`, leaving the others locked"
    And the eval harness runs gg with the arguments "state rm specs/a.md 1.1 --path coding"

  @cli-state-rm-rm-2.2
  Scenario: the eval of gg state rm --path passes with the gg under test
    Then the eval harness's eval "cli-state-rm-rm-2.2" passes with the gg under test

  @cli-state-rm-rm-2.2
  Scenario: the eval of gg state rm --path fails with a gg that does not remove the item
    Then the eval harness's eval "cli-state-rm-rm-2.2" fails with a gg that does nothing

  @cli-state-rm-rm-2.3
  Scenario: the evals have an eval of gg state rm failing on a repeated number without --path
    Then the eval harness has the eval "cli-state-rm-rm-2.3" "fails on a repeated number without `--path`"

  @cli-state-rm-rm-2.3
  Scenario: the eval of gg state rm without --path passes with the gg under test
    Then the eval harness's eval "cli-state-rm-rm-2.3" passes with the gg under test

  @cli-state-rm-rm-2.3
  Scenario: the eval of gg state rm without --path fails with a gg that does not refuse
    Then the eval harness's eval "cli-state-rm-rm-2.3" fails with a gg that does nothing
