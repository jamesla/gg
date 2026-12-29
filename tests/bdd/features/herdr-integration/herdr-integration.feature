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
        @a-1.1
        Scenario: one thing
      """

  @herdr-integration-herdr-integration-1.1
  Scenario Outline: gg <command> appears in herdr's agent pane, working while it runs and done once it has
    Given gg runs in a herdr terminal
    And a fake model that replies in turn:
      | [] |
      | []\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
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
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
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
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply"
    Then the exit code is 0
    And stdout mentions "⏺ done"
    And stdout does not mention "report-agent"
    And stderr is empty
    And herdr was told gg is "working", then "done"

  @herdr-integration-herdr-integration-1.2 @herdr-integration-herdr-integration-1.4
  Scenario Outline: gg <command> reports to its herdr-app terminal, as the app gg, working while it runs and done once it has
    Given gg runs in a herdr-app terminal
    And a fake model that replies in turn:
      | [] |
      | []\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg <command>"
    Then the exit code is 0
    And gg reported to its terminal "state=working:app=gg", then "state=done:app=gg"
    And herdr was told nothing

    Examples:
      | command          |
      | plan             |
      | apply            |
      | generate --force |

  @herdr-integration-herdr-integration-1.2 @herdr-integration-herdr-integration-1.4
  Scenario: gg reports done to its herdr-app terminal when it fails
    Given gg runs in a herdr-app terminal
    And a fake model that fails with "boom"
    When I run "gg apply"
    Then the exit code is 1
    And gg reported to its terminal "state=working:app=gg", then "state=done:app=gg"

  @herdr-integration-herdr-integration-1.2
  Scenario: gg reports nothing to a terminal that is not herdr-app's
    Given gg runs in a terminal that is not herdr-app's
    And a fake model that replies in turn:
      | [] |
      | []\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply"
    Then the exit code is 0
    And gg reported nothing to its terminal

  @herdr-integration-herdr-integration-1.2 @herdr-integration-herdr-integration-1.3
  Scenario: in a herdr-app terminal inside a herdr pane, gg reports to both
    Given gg runs in a herdr-app terminal
    And gg runs in a herdr terminal
    And a fake model that replies in turn:
      | [] |
    When I run "gg plan"
    Then the exit code is 0
    And gg reported to its terminal "state=working:app=gg", then "state=done:app=gg"
    And herdr was told gg is "working", then "done"

  @herdr-integration-herdr-integration-1.3
  Scenario: in a herdr pane, gg reports with herdr's cli, pane report-agent
    Given gg runs in a herdr terminal
    And a fake model that replies in turn:
      | [] |
    When I run "gg plan"
    Then the exit code is 0
    And herdr was told gg is "working", then "done"

  @herdr-integration-herdr-integration-1.3
  Scenario: gg does not report with herdr's cli when HERDR_ENV is not 1
    Given a fake model that replies in turn:
      | [] |
    When I run "gg plan" with "HERDR_ENV" set to "0"
    Then the exit code is 0
    And herdr was told nothing

  @herdr-integration-herdr-integration-1.4
  Scenario Outline: gg <command> reports nothing, as it is not apply, generate or plan
    Given gg runs in a herdr-app terminal
    And gg runs in a herdr terminal
    When I run "gg <command>"
    Then the exit code is 0
    And gg reported nothing to its terminal
    And herdr was told nothing

    Examples:
      | command                |
      | state ls               |
      | scaffold feature b     |

  @herdr-integration-herdr-integration-1.5
  Scenario Outline: gg <command> writes its OSC 7501 reports to the tty, never to stdout or stderr
    Given gg runs in a herdr-app terminal
    And a fake model that replies in turn:
      | [] |
      | []\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg <command>"
    Then the exit code is 0
    And gg reported to its terminal "state=working:app=gg", then "state=done:app=gg"
    And neither stdout nor stderr holds an OSC 7501 report

    Examples:
      | command          |
      | plan             |
      | apply --verbose  |

  @herdr-integration-herdr-integration-2.2
  Scenario: the evals have an eval running gg plan in a stubbed herdr-app terminal and checking the status the stub shows
    Then the eval harness has the eval "herdr-integration-herdr-integration-2.2" "runs gg plan in a stubbed herdr-app terminal and the stub shows status app `gg`, state `working` while it runs, and its `turn` one higher once it exits"
    And the eval harness marks the eval "herdr-integration-herdr-integration-2.2" stubbed

  @herdr-integration-herdr-integration-2.2
  Scenario: the eval of gg in a herdr-app terminal fails with a gg that does nothing
    Then the eval harness's eval "herdr-integration-herdr-integration-2.2" fails with a gg that does nothing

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
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    Then the eval harness's eval "herdr-integration-herdr-integration-2.1" passes with the gg under test and the fake model

  @herdr-integration-herdr-integration-2.1
  Scenario: the eval of herdr being told gg is working fails with a gg that does nothing
    Then the eval harness's eval "herdr-integration-herdr-integration-2.1" fails with a gg that does nothing

  @herdr-integration-herdr-integration-1.6
  Scenario Outline: gg <command>, run interactively in a herdr-app terminal, reports done, then asks for a key and waits for one
    Given gg runs interactively in a herdr-app terminal
    And a fake model that replies in turn:
      | [] |
      | []\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I start "gg <command>"
    Then gg asks on stderr "press any key to continue" and waits for a key
    And gg reported to its terminal "state=working:app=gg", then "state=done:app=gg"
    When I press "x"
    Then gg exits with code 0

    Examples:
      | command          |
      | plan             |
      | apply            |
      | generate --force |

  @herdr-integration-herdr-integration-1.7
  Scenario: once a key is pressed gg ends the prompt's line and exits with plan's exit code
    Given gg runs interactively in a herdr-app terminal
    And a fake model that replies in turn:
      | [] |
    When I start "gg plan"
    Then gg asks on stderr "press any key to continue" and waits for a key
    When I press "x"
    Then gg exits with code 0
    And stderr mentions "press any key to continue"
    And stderr ends the line it ends with

  @herdr-integration-herdr-integration-1.7
  Scenario: gg exits with the exit code it would have exited with when it failed
    Given gg runs interactively in a herdr-app terminal
    And a fake model that fails with "boom"
    When I start "gg apply"
    Then gg asks on stderr "press any key to continue" and waits for a key
    When I press "x"
    Then gg exits with code 1

  @herdr-integration-herdr-integration-1.7
  Scenario: ctrl+c counts as a key
    Given gg runs interactively in a herdr-app terminal
    And a fake model that replies in turn:
      | [] |
    When I start "gg plan"
    Then gg asks on stderr "press any key to continue" and waits for a key
    When I press "\x03"
    Then gg exits with code 0

  @herdr-integration-herdr-integration-1.8
  Scenario: run interactively outside a herdr-app terminal, gg never waits
    Given gg runs interactively in a terminal that is not herdr-app's
    And a fake model that replies in turn:
      | [] |
    When I start "gg plan"
    Then gg exits with code 0
    And stderr does not mention "press any key"

  @herdr-integration-herdr-integration-1.8
  Scenario: in a herdr-app terminal, not run interactively, gg never waits
    Given gg runs in a herdr-app terminal
    And a fake model that replies in turn:
      | [] |
    When I run "gg plan"
    Then the exit code is 0
    And stderr does not mention "press any key"
    And gg reported to its terminal "state=working:app=gg", then "state=done:app=gg"

  @herdr-integration-herdr-integration-1.8
  Scenario: not in a terminal at all, gg never waits
    Given a fake model that replies in turn:
      | [] |
    When I run "gg plan" with "HC_TERMINAL_ID" set to "t1"
    Then the exit code is 0
    And stderr does not mention "press any key"

  @herdr-integration-herdr-integration-2.2
  Scenario: the eval of gg in a stubbed herdr-app terminal passes with the gg under test
    Then the eval harness's eval "herdr-integration-herdr-integration-2.2" passes with the gg under test

  @herdr-integration-herdr-integration-2.3
  Scenario: the evals have an eval of gg plan waiting for a key in a stubbed herdr-app terminal, shown as done
    Then the eval harness has the eval "herdr-integration-herdr-integration-2.3" "runs gg plan interactively from the root shell of a stubbed herdr-app terminal and the stub still shows status app `gg`, state `done` once plan has finished, while gg waits for a key"
    And the eval harness marks the eval "herdr-integration-herdr-integration-2.3" stubbed

  @herdr-integration-herdr-integration-2.4
  Scenario: the evals have an eval pressing a key and gg exiting with plan's exit code
    Then the eval harness has the eval "herdr-integration-herdr-integration-2.4" "presses a key and gg exits with plan's exit code, the shell is back in the foreground"
    And the eval harness marks the eval "herdr-integration-herdr-integration-2.4" stubbed

  @herdr-integration-herdr-integration-2.5
  Scenario: the evals have an eval of gg plan with stdout piped never waiting for a key
    Then the eval harness has the eval "herdr-integration-herdr-integration-2.5" "runs gg plan in a stubbed herdr-app terminal with stdout piped and gg exits with its exit code without waiting for a key"
    And the eval harness marks the eval "herdr-integration-herdr-integration-2.5" stubbed

  @herdr-integration-herdr-integration-2.3 @herdr-integration-herdr-integration-2.4 @herdr-integration-herdr-integration-2.5
  Scenario Outline: the eval <id> passes with the gg under test
    Then the eval harness's eval "<id>" passes with the gg under test

    Examples:
      | id                                      |
      | herdr-integration-herdr-integration-2.3 |
      | herdr-integration-herdr-integration-2.4 |
      | herdr-integration-herdr-integration-2.5 |

  @herdr-integration-herdr-integration-2.3 @herdr-integration-herdr-integration-2.4 @herdr-integration-herdr-integration-2.5
  Scenario Outline: the eval <id> fails with a gg that does nothing
    Then the eval harness's eval "<id>" fails with a gg that does nothing

    Examples:
      | id                                      |
      | herdr-integration-herdr-integration-2.3 |
      | herdr-integration-herdr-integration-2.4 |
      | herdr-integration-herdr-integration-2.5 |
