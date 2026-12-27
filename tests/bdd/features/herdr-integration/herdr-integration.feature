Feature: herdr-integration

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      """
    And a file "tests/bdd/features/a.feature" containing:
      """
      Feature: a
      """

  @herdr-integration-herdr-integration-1.1
  Scenario Outline: gg <command> appears in herdr's agent pane, working while it runs and done once it has
    Given gg runs in a herdr terminal
    And a fake model that replies in turn:
      | [] |
      | [] |
    When I run "gg <command>"
    Then the exit code is 0
    And herdr was told gg is "working", then "done"
    And stderr is empty

    Examples:
      | command |
      | plan    |
      | apply   |

  @herdr-integration-herdr-integration-1.1
  Scenario: gg appears as done in herdr's agent pane when it fails
    Given gg runs in a herdr terminal
    And a fake model that fails with "boom"
    When I run "gg apply"
    Then the exit code is 1
    And herdr was told gg is "working", then "done"

  @herdr-integration-herdr-integration-1.1
  Scenario: gg tells herdr nothing when it does not run in herdr
    Given a fake model that replies in turn:
      | []   |
      | done |
    When I run "gg apply"
    Then the exit code is 0
    And stdout mentions "⏺ done"
    And stderr is empty
    And herdr was told nothing

  @herdr-integration-herdr-integration-1.1
  Scenario: what gg tells herdr goes to its terminal, not to its output
    Given gg runs in a herdr terminal
    And a fake model that replies in turn:
      | []   |
      | done |
    When I run "gg apply"
    Then the exit code is 0
    And stdout mentions "⏺ done"
    And stdout does not mention "report-agent"
    And stderr is empty
    And herdr was told gg is "working", then "done"

  @herdr-integration-herdr-integration-2.1
  Scenario: the evals have an eval running gg apply and checking herdr's agent pane is told gg is working
    Then the eval harness has the eval "herdr-integration-herdr-integration-2.1" "runs gg apply and ensures that herdr agent pane gets notified of working status"
    And the eval harness runs gg with the arguments "apply"

  @herdr-integration-herdr-integration-2.1
  Scenario: the eval of herdr being told gg is working passes with the gg under test
    Given a fake model that in turn:
      | says | []   |
      | ends |      |
      | says | done |
    Then the eval harness's eval "herdr-integration-herdr-integration-2.1" passes with the gg under test and the fake model

  @herdr-integration-herdr-integration-2.1
  Scenario: the eval of herdr being told gg is working fails with a gg that does nothing
    Then the eval harness's eval "herdr-integration-herdr-integration-2.1" fails with a gg that does nothing
