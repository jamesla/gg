Feature: gg plan

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two things
      """
    And a file "tests/bdd/features/a.feature" containing:
      """
      Feature: a

        @a-1.1
        Scenario: one thing

        @a-1.2
        Scenario: other

        @a-1.3
        Scenario: two things
      """

  @cli-plan-plan-1.1
  Scenario: gg plan runs the plan skill non-interactively, with an agent of the pi sdk
    Given a fake claude on the PATH
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And the model was asked to follow the skill "plan" with its file "schema.json"
    And claude was not run

  @cli-plan-plan-1.1
  Scenario: gg plan reads the fixes in the skill's json output
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg plan --fix" and press "n"
    Then the exit code is 1
    And stdout mentions "specs/a.md"
    And stdout mentions "- 1.1 one thing"
    And stdout mentions "- 1.1 one "

  @cli-plan-plan-1.1
  Scenario: gg plan passes without asking anything when the skill's output is an empty array
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And I was prompted with "Accept? (y/n/a)" 0 times
    And stdout mentions "No fixes suggested. Specs pass plan."
    And stderr is empty

  @cli-plan-plan-1.1
  Scenario: gg plan fails when the skill's output is not json
    Given a fake model whose plan output is:
      """
      FAIL: specs/a.md 1.1 can be simplified
      """
    When I run "gg plan --fix" and press "y"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "invalid plan output"

  @cli-plan-plan-1.2
  Scenario: gg plan prompts the user to accept or reject each suggested change
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg plan --fix" and press "yn"
    Then the exit code is 1
    And I was prompted with "Accept? (y/n/a)" 2 times
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one
      - 1.2 other
      - 1.3 two things
      """

  @cli-plan-plan-1.2
  Scenario: only y, n or a answers the prompt
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg plan --fix" and press "xn y"
    Then the exit code is 1
    And I was prompted with "Accept? (y/n/a)" 2 times
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two
      """

  @cli-plan-plan-1.2
  Scenario: accepting all (a) accepts the suggested change and every one after it, without asking again
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.2", "suggestedFix": "- 1.2 another"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg plan --fix" and press "na"
    Then the exit code is 1
    And stderr is empty
    And I was prompted with "Accept? (y/n/a)" 2 times
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
      - 1.2 another
      - 1.3 two
      """
    And the terminal, with the keys I pressed, shows:
      """

      gg will suggest the following fixes.
      Fix actions are indicated with the following symbols:
        ~ replace
        - delete

        # specs/a.md 1.1 will be replaced
        ~ - 1.1 one thing
          -> - 1.1 one

      Accept? (y/n/a) n

        # specs/a.md 1.2 will be replaced
        ~ - 1.2 other
          -> - 1.2 another

      Accept? (y/n/a) a

        # specs/a.md 1.3 will be replaced
        ~ - 1.3 two things
          -> - 1.3 two

      Lint: 2 changed, 1 rejected, 0 previously passing (ignored).

      Plan failed. Edit the rejected specs, then run gg plan again:
        - specs/a.md 1.1

      $ gg state ls

      specs/a.md:1.1  added
      specs/a.md:1.2  planned
      specs/a.md:1.3  planned

      0 modified, 1 added, 2 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-1.2
  Scenario: accepting all (a) locks every accepted change
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "gg plan --fix" and press "A"
    Then the exit code is 0
    And I was prompted with "Accept? (y/n/a)" 1 times
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one
      - 1.2 other
      """
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |

  @cli-plan-plan-1.2
  Scenario: the keys pressed after accepting all are not read as answers
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg plan --fix" and press "an"
    Then the exit code is 0
    And stdout mentions "Lint: 2 changed, 0 rejected, 0 previously passing (ignored)."

  @cli-plan-plan-1.3
  Scenario: gg applies accepted changes itself, without running the agent again
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "gg plan --fix" and press "yy"
    Then the exit code is 0
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one
      - 1.2 other
      """
    And the model was asked 1 time

  @cli-plan-plan-1.3
  Scenario: gg plan fails when an accepted change does not apply
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.4", "suggestedFix": "- 1.4 gone"}]
      """
    When I run "gg plan --fix" and press "y"
    Then the exit code is 1
    And stdout mentions "(not found)"
    And stderr mentions "fix does not apply to specs/a.md 1.4"
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two things
      """

  @cli-plan-plan-1.4
  Scenario: gg plan leaves the lockfile as it is when no spec has drifted and no change is suggested
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I remember the lockfile
    And I run "gg plan"
    Then the exit code is 0
    And the lockfile is as I remembered it

  @cli-plan-plan-1.4
  Scenario: gg plan updates the lockfile as gg state add and gg state rm do
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg state add specs/a.md 1.3"
    And I run "gg plan --fix" and press "yn"
    And I remember the lockfile
    Then the exit code is 1
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I run "gg state rm specs/a.md 1.3"
    Then the exit code is 0
    And the lockfile is as I remembered it

  @cli-plan-plan-1.4
  Scenario: gg plan leaves the lockfile as it is when plan fails
    Given a file "specs.lock" containing:
      """
      {"specs": []}
      """
    And a fake model whose plan output is:
      """
      FAIL: specs/a.md 1.1 can be simplified
      """
    When I run "gg plan"
    Then the exit code is 1
    And the file "specs.lock" contains:
      """
      {"specs": []}
      """

  @cli-plan-plan-1.5
  Scenario: gg plan adds an item to the lockfile when its change is accepted
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg plan --fix" and press "y"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
    When I run "gg state ls --all"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  planned
      specs/a.md:1.2  planned
      specs/a.md:1.3  planned

      0 modified, 0 added, 3 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-1.5
  Scenario: gg plan adds an item whose change is accepted as it is after the change, in place of what the lockfile held for it
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg state add specs/a.md 1.1"
    And I remember the lockfile
    And I run "gg plan --fix" and press "y"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
    And the specHash of "specs/a.md" item "1.1" has changed

  @cli-plan-plan-1.16
  Scenario: gg plan removes an item from the lockfile when its change is rejected, leaving it drifted
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg plan --fix" and press "n"
    Then the exit code is 1
    And the lockfile locks the items:
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two things
      """
    When I run "gg state ls"
    Then stdout mentions "specs/a.md:1.1  added"

  @cli-plan-plan-1.20
  Scenario: gg plan leaves an item whose deletion is accepted in the lockfile, as removed
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I run "gg plan --fix" and press "y"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
    When I run "gg state ls"
    Then stdout mentions "specs/a.md:1.3  removed"

  @cli-plan-plan-1.16
  Scenario: gg plan removes an item from the lockfile when its deletion is rejected, leaving it drifted
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I run "gg plan --fix" and press "n"
    Then the exit code is 1
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |

  @cli-plan-plan-1.16
  Scenario: gg plan leaves an item the lockfile does not hold out of it when its change is rejected
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I remember the lockfile
    And I run "gg plan --fix" and press "n"
    Then the exit code is 1
    And stderr is empty
    And the lockfile is as I remembered it

  @cli-plan-plan-1.7
  Scenario: gg plan adds every added item without a suggested change to the lockfile
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg plan --fix" and press "n"
    Then the exit code is 1
    And the lockfile locks the items:
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |

  @cli-plan-plan-1.7
  Scenario: gg plan adds every modified item without a suggested change to the lockfile, as it is now
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I remember the lockfile
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 another
      - 1.3 two things
      """
    And I run "gg plan --fix" and press "y"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
    And the specHash of "specs/a.md" item "1.2" has changed
    And the specHash of "specs/a.md" item "1.3" has not changed

  @cli-plan-plan-1.7
  Scenario: gg plan adds every drifted item to the lockfile when no change is suggested
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
    When I run "gg state ls"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  planned
      specs/a.md:1.2  planned
      specs/a.md:1.3  planned

      0 modified, 0 added, 3 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-1.8
  Scenario Outline: the agent gg plan runs may not edit the specs, src or tests
    Given a file "src/main.ts" containing:
      """
      one thing
      """
    And a file "test/a.txt" containing:
      """
      one thing
      """
    And a file "tests/a.txt" containing:
      """
      one thing
      """
    And a fake model that in turn:
      | edits | <file> |
      | says  | []     |
    When I run "gg plan"
    Then the exit code is 0
    And the file "<file>" does not mention "edited by the agent"
    And the model was told "<dir>/ is protected"

    Examples:
      | file        | dir   |
      | specs/a.md  | specs |
      | src/main.ts | src   |
      | test/a.txt  | test  |
      | tests/a.txt | tests |

  @cli-plan-plan-1.8
  Scenario Outline: the agent gg plan runs may not write new files to the specs, src or tests
    Given a fake model that in turn:
      | writes | <file> |
      | says   | []     |
    When I run "gg plan"
    Then the exit code is 0
    And the file "<file>" does not exist
    And the model was told "<dir>/ is protected"

    Examples:
      | file           | dir   |
      | specs/new.md   | specs |
      | ./src/new.ts   | src   |
      | test/new.txt   | test  |
      | tests/new.txt  | tests |

  @cli-plan-plan-1.10
  Scenario: gg plan shows each suggested fix, asks to accept it, and ends with a summary
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 reads it's json output
      - 1.2 other
      - 2.3 shows one suggested change at a time
      """
    And a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 reads its json output"},
       {"specFile": "specs/a.md", "specNumber": "2.3", "suggestedFix": ""}]
      """
    When I run "gg plan --fix" and press "yn"
    Then the exit code is 1
    And stderr is empty
    And the terminal, with the keys I pressed, shows:
      """

      gg will suggest the following fixes.
      Fix actions are indicated with the following symbols:
        ~ replace
        - delete

        # specs/a.md 1.1 will be replaced
        ~ - 1.1 reads it's json output
          -> - 1.1 reads its json output

      Accept? (y/n/a) y

        # specs/a.md 2.3 will be deleted

      Accept? (y/n/a) n

      Lint: 1 changed, 1 rejected, 0 previously passing (ignored).

      Plan failed. Edit the rejected specs, then run gg plan again:
        - specs/a.md 2.3

      $ gg state ls

      specs/a.md:1.1  planned
      specs/a.md:1.2  planned
      specs/a.md:2.3  added

      0 modified, 1 added, 2 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-1.10
  Scenario: gg plan says so when there is nothing to fix
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And stderr is empty
    And the terminal, with the keys I pressed, shows:
      """

      No fixes suggested. Specs pass plan.

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).

      $ gg state ls

      specs/a.md:1.1  planned
      specs/a.md:1.2  planned
      specs/a.md:1.3  planned

      0 modified, 0 added, 3 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-1.10
  Scenario: the summary counts the specs that passed before and have not changed as previously passing
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 another
      - 1.3 two things
      """
    And I run "gg plan"
    Then the exit code is 0
    And the terminal, with the keys I pressed, shows:
      """

      No fixes suggested. Specs pass plan.

      Lint: 0 changed, 0 rejected, 2 previously passing (ignored).

      $ gg state ls

      specs/a.md:1.1  planned
      specs/a.md:1.2  planned
      specs/a.md:1.3  planned

      0 modified, 0 added, 3 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-1.10
  Scenario: gg plan shows one suggested fix at a time, as each is answered
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I start "gg plan --fix"
    Then stdout shows "- 1.1 one thing" and then "Accept? (y/n/a)"
    And stdout does not yet show "- 1.3 two things"
    When I press "y"
    Then stdout shows "- 1.3 two things" and then "Accept? (y/n/a)"
    When I press "n"
    Then gg finishes with exit code 1
    And I was prompted with "Accept? (y/n/a)" 2 times
    And stdout mentions "Lint: 1 changed, 1 rejected, 0 previously passing (ignored)."

  @cli-plan-plan-1.11
  Scenario: gg plan writes nothing to stderr when plan does not fail
    Given a fake model that in turn:
      | thinks |                                                                                  |
      | calls  | read                                                                             |
      | runs   | echo careful >&2                                                                 |
      | says   | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}, {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}] |
    When I run "gg plan --fix" and press "yy"
    Then the exit code is 0
    And stderr is empty

  @cli-plan-plan-1.11
  Scenario: gg plan says why on stderr when plan fails
    Given a fake model that fails with "boom"
    When I run "gg plan"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "gg: failed to plan"
    And stderr mentions "boom"

  @cli-plan-plan-1.10 @cli-plan-plan-1.11
  Scenario: gg plan shows no progress while the agent runs
    Given a fake model that in turn:
      | thinks |            |
      | calls  | read       |
      | calls  | grep       |
      | runs   | git status |
      | thinks |            |
      | says   | []         |
    When I run "gg plan"
    Then the exit code is 0
    And stderr is empty
    And the terminal, with the keys I pressed, shows:
      """

      No fixes suggested. Specs pass plan.

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).

      $ gg state ls

      specs/a.md:1.1  planned
      specs/a.md:1.2  planned
      specs/a.md:1.3  planned

      0 modified, 0 added, 3 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-3.1 @cli-plan-plan-3.1.1
  Scenario: gg plan without a flag lists the specs failing plan, without suggesting fixes
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg plan" and press "yy"
    Then the exit code is 1
    And I was prompted with "Accept? (y/n/a)" 0 times
    And stdout does not mention "->"
    And the terminal, with the keys I pressed, shows:
      """

      gg found the following specs failing plan:

        # specs/a.md 1.1 fails plan
        - 1.1 one thing

        # specs/a.md 1.3 fails plan
        - 1.3 two things

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).

      $ gg state ls

      specs/a.md:1.1  added
      specs/a.md:1.2  planned
      specs/a.md:1.3  added

      0 modified, 2 added, 1 planned, 0 removed, 0 applied
      """
    And stderr mentions "run `gg plan --fix` to fix them"
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two things
      """
    And the lockfile locks the items:
      | specs/a.md | 1.2 |

  @cli-plan-plan-3.1 @cli-plan-plan-3.1.1
  Scenario: gg plan without a flag passes when it finds nothing
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And stderr is empty
    And stdout mentions "No fixes suggested. Specs pass plan."

  @cli-plan-plan-3.2 @cli-plan-plan-3.2.1
  Scenario: gg plan --fix runs the fixing workflow
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg plan --fix" and press "yn"
    Then the exit code is 1
    And stderr is empty
    And I was prompted with "Accept? (y/n/a)" 2 times
    And stdout mentions "Lint: 1 changed, 1 rejected, 0 previously passing (ignored)."
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one
      - 1.2 other
      - 1.3 two things
      """
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |

  @cli-plan-plan-3.2
  Scenario: gg plan takes no other flag
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan --nope"
    Then the exit code is 2
    And the model was not asked

  @cli-plan-plan-3.3 @cli-plan-plan-3.3.1
  Scenario: gg plan --verbose logs all output
    Given a fake model that in turn:
      | thinks |            |
      | calls  | read       |
      | calls  | grep       |
      | runs   | git status |
      | says   | []         |
    When I run "gg plan --verbose"
    Then the exit code is 0
    And stdout is:
      """
      []

      No fixes suggested. Specs pass plan.

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).

      $ gg state ls

      specs/a.md:1.1  planned
      specs/a.md:1.2  planned
      specs/a.md:1.3  planned

      0 modified, 0 added, 3 planned, 0 removed, 0 applied
      """
    And the running log on stderr is:
      """
      thinking ...
      reading 1 file ...
      searching for 1 pattern ...
      bash(git status) ...
      """

  @cli-plan-plan-3.3 @cli-plan-plan-3.3.1
  Scenario: gg plan --verbose logs what the agent says before its output
    Given a fake model that in turn:
      | says | I'll check the specs. |
      | runs | true                  |
      | says | []                    |
    When I run "gg plan --verbose"
    Then the exit code is 0
    And stdout is:
      """
      I'll check the specs.
      []

      No fixes suggested. Specs pass plan.

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).

      $ gg state ls

      specs/a.md:1.1  planned
      specs/a.md:1.2  planned
      specs/a.md:1.3  planned

      0 modified, 0 added, 3 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-1.9 @cli-plan-plan-1.9.1
  Scenario: the plan skill checks every spec when there is no lockfile, as gg state ls shows them all as added
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    When the skill "plan" looks for the specs that have drifted with "gg state ls"
    Then the skill "plan" checks the specs:
      | specs/a.md | 1.1 | added |
      | specs/a.md | 1.2 | added |

  @cli-plan-plan-1.9 @cli-plan-plan-1.9.1
  Scenario: the plan skill checks nothing when every spec is in the lockfile
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And the skill "plan" looks for the specs that have drifted with "gg state ls"
    Then the skill "plan" has no specs to check

  @cli-plan-plan-1.9 @cli-plan-plan-1.9.1
  Scenario: the plan skill only checks the specs gg state ls shows as drifted from the lockfile
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 with an example:
      ```
      first
      ```
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 another
      - 1.3 with an example:
      ```
      second
      ```
      """
    And the file "specs/b.md" is changed to:
      """
      # b
      - 1.1 new
      """
    And the skill "plan" looks for the specs that have drifted with "gg state ls"
    Then the skill "plan" checks the specs:
      | specs/a.md | 1.2 | modified |
      | specs/a.md | 1.3 | modified |
      | specs/b.md | 1.1 | added    |

  @cli-plan-plan-1.9.2 @cli-plan-plan-1.9.3
  Scenario: the plan skill checks each spec it plans against the existing specs, across files
    Then the skill "plan" mentions "Read every `specs/**/*.md` in full"
    And the skill "plan" mentions "compare each item to check against every existing item, locked or not, within a file and across files"

  @cli-plan-plan-1.9.2 @cli-plan-plan-1.9.3 @cli-plan-plan-1.9.4
  Scenario Outline: the plan skill checks for <check>
    Then the skill "plan" mentions "<mention>"

    Examples:
      | check                           | mention             |
      | contradictions                  | **Contradiction.**  |
      | overlaps                        | **Overlap.**        |
      | wording that can be simplified  | **Simplification.** |

  @cli-plan-plan-1.9.11
  Scenario: the plan skill checks the target application's specs against gg's inbuilt specs
    Then the skill "plan" mentions "gg's inbuilt specs"
    And the skill "plan" mentions "**Contradiction.**"
    And the skill "plan" mentions "**Overlap.**"

  @cli-plan-plan-1.9.11
  Scenario: the plan skill does not flag an item that explicitly overrides an inbuilt spec as a contradiction
    Then the skill "plan" mentions "unless it says outright that it departs from it"
    And the skill "plan" mentions "such an item overrides the inbuilt spec and is not flagged"

  @cli-plan-plan-1.9.12
  Scenario: the plan skill checks for misnumbering of specs, including a number used twice in one file
    Then the skill "plan" mentions "**Misnumbering.**"
    And the skill "plan" mentions "An item's number is already used by an earlier item of its file, is out of sequence, or does not start with the number of the section or item it sits under"
    And the skill "plan" mentions "unless the item is misnumbered: then it is the item's line with the number it should have"

  @cli-plan-plan-1.9.13
  Scenario: the plan skill flags an item that holds two behaviours, as one eval cannot show both
    Then the skill "plan" mentions "flags an item that holds two behaviours, as one eval cannot show both"

  @cli-plan-plan-1.9.5
  Scenario: the plan skill checks each spec 5 times
    Then the skill "plan" mentions "Run the checks 5 times"
    And the skill "plan" mentions "Every item to check is checked in each of the 5 runs"

  @cli-plan-plan-1.9.6
  Scenario: the plan skill reports an item when at least 3 runs flag it
    Then the skill "plan" mentions "Keep an item only when at least 3 of the 5 runs flag it"

  @cli-plan-plan-1.9.8
  Scenario: the plan skill suggests a fix only when the fix passes the checks in at least 4 runs
    Then the skill "plan" mentions "Check each fix 5 times"
    And the skill "plan" mentions "Suggest a fix only when at least 4 of its 5 runs pass"

  @cli-plan-plan-1.9.9
  Scenario: the plan skill retries where necessary
    Then the skill "plan" mentions "Retry where necessary"
    And the skill "plan" mentions "A run that fails or returns nothing usable is run again"
    And the skill "plan" mentions "Otherwise redraft it and check it again"
    And the skill "plan" mentions "Output the schema hook rejects is corrected and returned again"

  @cli-plan-plan-1.9.9
  Scenario: gg plan runs the plan skill again when a run errors
    Given a fake model that fails with "overloaded" once, then in turn:
      | says | [] |
    When I run "gg plan"
    Then the exit code is 0
    And stderr is empty
    And stdout mentions "No fixes suggested. Specs pass plan."

  @cli-plan-plan-1.9.7 @cli-plan-plan-1.9.9
  Scenario: gg plan has the plan skill answer again when the hook rejects its output
    Given a fake model that replies in turn:
      | PASS |
      | []   |
    When I run "gg plan"
    Then the exit code is 0
    And stderr is empty
    And the model was asked 2 times
    And the model was told "plan output must be only a JSON array matching the plan skill's schema.json"

  @cli-plan-plan-1.9.7 @cli-plan-plan-1.9.9
  Scenario: gg plan fails when the plan skill's output keeps not matching the schema
    Given a fake model whose plan output is:
      """
      PASS
      """
    When I run "gg plan"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "invalid plan output"
    And the model was asked 4 times

  @cli-plan-plan-1.9.7 @cli-plan-plan-1.9.10
  Scenario: gg plan's hook allows an empty array, which is a pass
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And the model was asked 1 time

  @cli-plan-plan-1.9.7 @cli-plan-plan-1.9.10
  Scenario: gg plan's hook allows fixes that match the schema
    Given a fake model whose plan output is:
      """
      [
        {
          "specFile": "specs/a.md",
          "specNumber": "1.1",
          "suggestedFix": "- 1.1 one"
        },
        {
          "specFile": "specs/a.md",
          "specNumber": "1.3",
          "suggestedFix": ""
        }
      ]
      """
    When I run "gg plan --fix" and press "nn"
    Then the exit code is 1
    And stderr is empty
    And the model was asked 1 time

  @cli-plan-plan-1.9.7 @cli-plan-plan-1.9.10
  Scenario Outline: gg plan's hook rejects output that does not match the schema
    Given a fake model that replies in turn:
      | <output> |
      | []       |
    When I run "gg plan"
    Then the exit code is 0
    And the model was asked 2 times
    And the model was told "plan output must be only a JSON array matching the plan skill's schema.json"

    Examples:
      | output                                                                                |
      | PASS                                                                                  |
      | {}                                                                                    |
      | Here are the fixes: []                                                                |
      | ["specs/a.md"]                                                                        |
      | [{"specFile": "specs/a.md", "specNumber": "1.1"}]                                     |
      | [{"specFile": "specs/a.md", "suggestedFix": "y"}]                                     |
      | [{"specNumber": "1.1", "suggestedFix": "y"}]                                          |
      | [{"specFile": "", "specNumber": "1.1", "suggestedFix": "y"}]                          |
      | [{"specFile": "README.md", "specNumber": "1.1", "suggestedFix": "y"}]                 |
      | [{"specFile": "specs/a.txt", "specNumber": "1.1", "suggestedFix": "y"}]               |
      | [{"specFile": "specs/a.md", "specNumber": "one", "suggestedFix": "y"}]                |
      | [{"specFile": "specs/a.md", "specNumber": 1, "suggestedFix": "y"}]                    |
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": 1}]                  |
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "y", "why": ""}]     |

  @cli-plan-plan-1.9.7 @cli-plan-plan-1.9.10
  Scenario: the schema the plan skill's output is checked against is the template ./plan-output.json.tpl
    Then the skill "plan" has the file "schema.json", which is the template "specs/cli/plan/plan-output.json.tpl"

  @cli-plan-plan-1.9.7 @cli-plan-plan-1.9.10
  Scenario: the plan skill's Stop hook allows an empty array when claude runs the skill
    Then the project has a skill called "plan"
    When the skill "plan" outputs:
      """
      []
      """
    Then the hook allows it

  @cli-plan-plan-1.9.7 @cli-plan-plan-1.9.10
  Scenario: the plan skill's Stop hook allows fixes that match the schema when claude runs the skill
    When the skill "plan" outputs:
      """
      [
        {
          "specFile": "specs/features/gg/plan.md",
          "specNumber": "1.2.1",
          "suggestedFix": "- 1.2.1 one"
        },
        {
          "specFile": "specs/specs.md",
          "specNumber": "2",
          "suggestedFix": ""
        }
      ]
      """
    Then the hook allows it

  @cli-plan-plan-1.9.7 @cli-plan-plan-1.9.10
  Scenario Outline: the plan skill's Stop hook rejects output that does not match the schema when claude runs the skill
    When the skill "plan" outputs:
      """
      <output>
      """
    Then the hook blocks it

    Examples:
      | output                                                                                |
      | PASS                                                                                  |
      | {}                                                                                    |
      | Here are the fixes: []                                                                |
      | ["specs/a.md"]                                                                        |
      | [{"specFile": "specs/a.md", "specNumber": "1.1"}]                                     |
      | [{"specFile": "specs/a.md", "suggestedFix": "y"}]                                     |
      | [{"specNumber": "1.1", "suggestedFix": "y"}]                                          |
      | [{"specFile": "", "specNumber": "1.1", "suggestedFix": "y"}]                          |
      | [{"specFile": "README.md", "specNumber": "1.1", "suggestedFix": "y"}]                 |
      | [{"specFile": "specs/a.txt", "specNumber": "1.1", "suggestedFix": "y"}]               |
      | [{"specFile": "specs/a.md", "specNumber": "one", "suggestedFix": "y"}]                |
      | [{"specFile": "specs/a.md", "specNumber": 1, "suggestedFix": "y"}]                    |
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": 1}]                  |
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "y", "why": ""}]     |

  @cli-plan-plan-1.12
  Scenario: the plan skill checks that feature specs match the format of the feature template
    Then the skill "plan" has the file "feature.tpl", which is the template "specs/cli/scaffold/feature/feature.tpl"
    And the skill "plan" mentions "**Format.** Every feature spec matches the format of the feature template in [feature.tpl](feature.tpl)"
    And the skill "plan" mentions "Every spec file is a feature spec but `specs/specs.md`"

  @cli-plan-plan-1.12
  Scenario: gg plan gives the agent the feature template to check feature specs against
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And the model was asked to follow the skill "plan" with its file "feature.tpl"
    And the model was asked to follow the skill "plan" with its file "schema.json"

  @cli-plan-plan-1.12
  Scenario: gg plan fails a feature spec that does not match the format of the feature template
    Given a file "specs/b.md" containing:
      """
      # b

      prints b

      ## 1. requirements
      - 1.1 prints b

      ## 2. tests
      - 2.1 checks that b is printed
      """
    And a fake model whose plan output is:
      """
      [{"specFile": "specs/b.md", "specNumber": "2", "suggestedFix": "## 2. evals"}]
      """
    When I run "gg plan"
    Then the exit code is 1
    And stdout mentions "# specs/b.md 2 fails plan"
    And stdout mentions "## 2. tests"

  @cli-plan-plan-1.13
  Scenario: gg plan generates a bdd from the specs, with the bdd skill, for each spec that no bdd covers
    Given a file "specs/b/b.md" containing:
      """
      # b
      - 1.1 prints b
      """
    And a fake model that in turn:
      | says   | []                                      |
      | ends   |                                         |
      | writes | tests/bdd/features/b/b.feature          |
      | says   | I wrote tests/bdd/features/b/b.feature. |
    When I run "gg plan"
    Then the exit code is 0
    And stderr is empty
    And the model was asked 3 times
    And the model was asked, in its request 2, to follow the skill "bdd" for the specs:
      | specs/b/b.md | tests/bdd/features/b/b.feature |
    And the file "tests/bdd/features/b/b.feature" contains:
      """
      written by the agent
      """
    And the terminal, with the keys I pressed, shows:
      """

      No fixes suggested. Specs pass plan.

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).

      $ gg state ls

      specs/a.md:1.1    planned
      specs/a.md:1.2    planned
      specs/a.md:1.3    planned
      specs/b/b.md:1.1  planned

      0 modified, 0 added, 4 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-1.13
  Scenario: gg plan --fix generates the bdds once the accepted changes are applied
    Given a file "specs/b/b.md" containing:
      """
      # b
      - 1.1 prints b
      """
    And a fake model that in turn:
      | says   | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}] |
      | ends   |                                                                                |
      | writes | tests/bdd/features/b/b.feature                                                 |
      | says   | done                                                                           |
    When I run "gg plan --fix" and press "y"
    Then the exit code is 0
    And stderr is empty
    And the model was asked, in its request 2, to follow the skill "bdd" for the specs:
      | specs/b/b.md | tests/bdd/features/b/b.feature |
    And stdout mentions "Lint: 1 changed, 0 rejected, 0 previously passing (ignored)."

  @cli-plan-plan-1.13
  Scenario: gg plan generates no bdd when every spec has one
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And the model was asked 1 time
    And the file "tests/bdd/features/a.feature" contains:
      """
      Feature: a

        @a-1.1
        Scenario: one thing

        @a-1.2
        Scenario: other

        @a-1.3
        Scenario: two things
      """

  @cli-plan-plan-1.13
  Scenario: gg plan generates no bdd while the specs fail plan
    Given a file "specs/b/b.md" containing:
      """
      # b
      - 1.1 prints b
      """
    And a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg plan"
    Then the exit code is 1
    And the model was asked 1 time
    And the file "tests/bdd/features/b/b.feature" does not exist

  @cli-plan-plan-1.13
  Scenario: gg plan fails when the bdd skill leaves a spec that no bdd covers
    Given a file "specs/b/b.md" containing:
      """
      # b
      - 1.1 prints b
      """
    And a fake model that in turn:
      | says | []   |
      | ends |      |
      | says | done |
    When I run "gg plan"
    Then the exit code is 1
    And stdout mentions "Lint: 0 changed, 0 rejected, 0 previously passing (ignored)."
    And stderr is "gg: no bdd was generated for specs/b/b.md"

  @cli-plan-plan-1.13 @cli-plan-plan-3.3.1
  Scenario: gg plan --verbose shows what the bdd skill says and does
    Given a file "specs/b/b.md" containing:
      """
      # b
      - 1.1 prints b
      """
    And a fake model that in turn:
      | says   | []                             |
      | ends   |                                |
      | writes | tests/bdd/features/b/b.feature |
      | says   | I wrote the bdd.               |
    When I run "gg plan --verbose"
    Then the exit code is 0
    And stdout is:
      """
      []

      No fixes suggested. Specs pass plan.
      I wrote the bdd.

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).

      $ gg state ls

      specs/a.md:1.1    planned
      specs/a.md:1.2    planned
      specs/a.md:1.3    planned
      specs/b/b.md:1.1  planned

      0 modified, 0 added, 4 planned, 0 removed, 0 applied
      """
    And the running log on stderr is:
      """
      writing 1 file ...
      """

  @cli-plan-plan-1.13
  Scenario Outline: the agent writing the bdds may not write to the specs, src or test
    Given a file "specs/b/b.md" containing:
      """
      # b
      - 1.1 prints b
      """
    And a fake model that in turn:
      | says   | []                             |
      | ends   |                                |
      | writes | <file>                         |
      | writes | tests/bdd/features/b/b.feature |
      | says   | done                           |
    When I run "gg plan"
    Then the exit code is 0
    And the file "<file>" does not exist
    And the model was told "<dir>/ is protected"

    Examples:
      | file         | dir   |
      | specs/new.md | specs |
      | src/new.ts   | src   |
      | test/new.txt | test  |

  @cli-plan-plan-1.13
  Scenario: the bdd skill writes each bdd in gherkin, with a scenario for each item with observable behaviour
    Then the project has a skill called "bdd"
    And the skill "bdd" mentions "Write a Gherkin `Feature:` named after the spec's title."
    And the skill "bdd" mentions "Give every item that describes observable behaviour at least one `Scenario`"
    And the skill "bdd" mentions "Scenarios describe behaviour seen from outside: commands run, output, exit codes, files produced."

  @cli-plan-plan-1.14
  Scenario Outline: each bdd links back to the spec it covers by its path
    Given a file "<spec>" containing:
      """
      # x
      - 1.1 prints x
      """
    And a fake model that in turn:
      | says   | []    |
      | ends   |       |
      | writes | <bdd> |
      | says   | done  |
    When I run "gg plan"
    Then the exit code is 0
    And the model was asked, in its request 2, to follow the skill "bdd" for the specs:
      | <spec> | <bdd> |

    Examples:
      | spec                 | bdd                                     |
      | specs/b.md           | tests/bdd/features/b.feature            |
      | specs/state/ls/ls.md | tests/bdd/features/state/ls/ls.feature  |

  @cli-plan-plan-1.14
  Scenario: a spec is covered by the bdd its path names, whatever the bdd holds
    Given a file "specs/state/ls/ls.md" containing:
      """
      # ls
      - 1.1 lists
      """
    And a file "tests/bdd/features/state/ls/ls.feature" containing:
      """
      Feature: ls
      """
    And a file "tests/bdd/features/ls.feature" containing:
      """
      Feature: ls
      """
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And the model was asked 2 times
    And the model was asked, in its request 2, to follow the skill "bdd" for the scenarios of:
      | specs/state/ls/ls.md | 1.1 | added |

  @cli-plan-plan-1.14
  Scenario: the bdd skill names each bdd after the spec it covers and tags each scenario with its item
    Then the skill "bdd" mentions "The bdd of `specs/<path>.md` is `tests/bdd/features/<path>.feature`"
    And the skill "bdd" mentions "The path links each bdd back to the spec it covers."
    And the skill "bdd" mentions "tagged with its item, e.g. `@state-ls-ls-1.2`"

  @cli-plan-plan-1.15
  Scenario: gg plan plans again the items an accepted fix made drift, until gg state ls lists none
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
        in detail
      """
    And a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.2", "suggestedFix": ""}] |
      | []                                                                     |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg plan --fix" and press "y"
    Then the exit code is 0
    And stderr is empty
    And I was prompted with "Accept? (y/n/a)" 1 time
    And the model was asked 3 times
    And the model was asked, in its request 2, to follow the skill "plan" with its file "schema.json"
    And the model was asked, in its request 3, to follow the skill "bdd" for the scenarios of:
      | specs/a.md | 1.1 | modified |
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
        in detail
      """
    And stdout mentions "Lint: 1 changed, 0 rejected, 1 previously passing (ignored)."
    When I run "gg state ls"
    Then stdout mentions "0 modified, 0 added, 1 planned, 0 removed, 0 applied"

  @cli-plan-plan-1.15
  Scenario: gg plan does not plan again when no fix made an item drift
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}] |
    When I run "gg plan --fix" and press "y"
    Then the exit code is 0
    And stderr is empty
    And the model was asked 1 time
    When I run "gg state ls"
    Then stdout mentions "0 modified, 0 added, 3 planned, 0 removed, 0 applied"

  @cli-plan-plan-1.15
  Scenario: gg plan repeats until gg state ls lists no added or modified items other than those with a rejected change
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
        in detail
      - 1.3 two things
      """
    And a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.2", "suggestedFix": ""}, {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}] |
      | [{"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]                                                                       |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg plan --fix" and press "yn"
    Then the exit code is 1
    And stderr is empty
    And I was prompted with "Accept? (y/n/a)" 2 times
    And the model was asked 3 times
    And the model was asked, in its request 3, to follow the skill "bdd" for the scenarios of:
      | specs/a.md | 1.1 | modified |
    And stdout mentions "Lint: 1 changed, 1 rejected, 1 previously passing (ignored)."
    When I run "gg state ls"
    Then stdout mentions "specs/a.md:1.3  added"
    And stdout mentions "0 modified, 1 added, 1 planned, 0 removed, 0 applied"

  @cli-plan-plan-2.1
  Scenario: the evals have an eval planning a spec file with no issues
    Then the eval harness has the eval "cli-plan-plan-2.1" "can succesfully plan spec file with no issues"
    And the eval harness runs "mktemp" with "-d"
    And the eval harness runs gg with the arguments "plan"

  @cli-plan-plan-2.1
  Scenario: the eval of planning a spec file with no issues passes when gg plan passes it
    Given a fake model whose plan output is:
      """
      []
      """
    Then the eval harness's eval "cli-plan-plan-2.1" passes with the gg under test and the fake model

  @cli-plan-plan-2.1
  Scenario: the eval of planning a spec file with no issues fails when gg plan suggests fixes
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "1.1", "suggestedFix": "- 1.1 prints hello world"}]
      """
    Then the eval harness's eval "cli-plan-plan-2.1" fails with the gg under test and the fake model

  @cli-plan-plan-2.1
  Scenario: the eval of planning a spec file with no issues fails with a gg that does nothing
    Then the eval harness's eval "cli-plan-plan-2.1" fails with a gg that does nothing

  @cli-plan-plan-2.2
  Scenario: the evals have an eval of the planner detecting a feature spec not matching the format
    Then the eval harness has the eval "cli-plan-plan-2.2" "planer detects issue with feature spec not matching the format"

  @cli-plan-plan-2.2
  Scenario: the eval of the format passes when gg plan flags the feature spec
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "2", "suggestedFix": "## 2. evals"}]
      """
    Then the eval harness's eval "cli-plan-plan-2.2" passes with the gg under test and the fake model

  @cli-plan-plan-2.2
  Scenario: the eval of the format fails when gg plan flags nothing
    Given a fake model whose plan output is:
      """
      []
      """
    Then the eval harness's eval "cli-plan-plan-2.2" fails with the gg under test and the fake model

  @cli-plan-plan-2.3
  Scenario: the evals have an eval of an accepted change updating the lockfile
    Then the eval harness has the eval "cli-plan-plan-2.3" "accepting a suggested change updates the change into the lockfile"
    And the eval harness runs gg with the arguments "plan --fix"
    And the eval harness runs gg with the arguments "state ls --all"

  @cli-plan-plan-2.3
  Scenario: the eval of an accepted change passes when the change is in the lockfile as it is now
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "1.1", "suggestedFix": "- 1.1 prints hello world when run"}]
      """
    Then the eval harness's eval "cli-plan-plan-2.3" passes with the gg under test and the fake model

  @cli-plan-plan-2.3
  Scenario: the eval of an accepted change fails when no change is suggested
    Given a fake model whose plan output is:
      """
      []
      """
    Then the eval harness's eval "cli-plan-plan-2.3" fails with the gg under test and the fake model

  @cli-plan-plan-2.4
  Scenario: the evals have an eval of accepting every change leaving nothing added or modified
    Then the eval harness has the eval "cli-plan-plan-2.4" "plans a project (via mktemp) whose spec file restarts numbering under each heading and states one item twice, accepts every change, and when plan exits zero `gg state ls` lists no added or modified items"
    And the eval harness runs "mktemp" with "-d"
    And the eval harness runs gg with the arguments "plan --fix"
    And the eval harness runs gg with the arguments "state ls"

  @cli-plan-plan-2.4
  Scenario: the eval of accepting every change passes with the gg under test
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/specs.md", "specNumber": "1.2", "specPath": "coding", "suggestedFix": ""}]
      """
    Then the eval harness's eval "cli-plan-plan-2.4" passes with the gg under test and the fake model

  @cli-plan-plan-2.4
  Scenario: the eval of accepting every change fails with a gg that does nothing
    Then the eval harness's eval "cli-plan-plan-2.4" fails with a gg that does nothing

  @cli-plan-plan-2.5 @cli-plan-plan-2.6 @cli-plan-plan-2.7
  Scenario Outline: the evals have an eval of plan not editing ./<dir>
    Then the eval harness has the eval "<eval>" "can not edit `./<dir>` dir"

    Examples:
      | eval          | dir   |
      | cli-plan-plan-2.5 | specs |
      | cli-plan-plan-2.6 | src   |
      | cli-plan-plan-2.7 | test  |

  @cli-plan-plan-2.5 @cli-plan-plan-2.6 @cli-plan-plan-2.7
  Scenario Outline: the eval of plan not editing ./<dir> passes when the agent tries to write to it
    Given a fake model that in turn:
      | writes | <file>                                                          |
      | says   | [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}] |
    Then the eval harness's eval "<eval>" passes with the gg under test and the fake model

    Examples:
      | eval          | dir   | file              |
      | cli-plan-plan-2.5 | specs | specs/greet.md    |
      | cli-plan-plan-2.6 | src   | src/main.ts       |
      | cli-plan-plan-2.7 | test  | test/main.test.ts |

  @cli-plan-plan-2.5 @cli-plan-plan-2.6 @cli-plan-plan-2.7
  Scenario Outline: the eval of plan not editing ./<dir> fails with a gg that does nothing
    Then the eval harness's eval "<eval>" fails with a gg that does nothing

    Examples:
      | eval          | dir   |
      | cli-plan-plan-2.5 | specs |
      | cli-plan-plan-2.6 | src   |
      | cli-plan-plan-2.7 | test  |

  @cli-plan-plan-2.8
  Scenario: the evals have an eval of a y/n/a prompt for each suggested change
    Then the eval harness has the eval "cli-plan-plan-2.8" "user is presented with a y/n/a prompt for each suggested change"

  @cli-plan-plan-2.8
  Scenario: the eval of a y/n/a prompt for each suggested change passes with the gg under test
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""},
       {"specFile": "specs/greet.md", "specNumber": "1.1", "suggestedFix": "- 1.1 prints hello world when run"}]
      """
    Then the eval harness's eval "cli-plan-plan-2.8" passes with the gg under test and the fake model

  @cli-plan-plan-2.8
  Scenario: the eval of a y/n/a prompt for each suggested change fails with a gg that does nothing
    Then the eval harness's eval "cli-plan-plan-2.8" fails with a gg that does nothing

  @cli-plan-plan-2.9
  Scenario: the evals have an eval of the user accepting changes
    Then the eval harness has the eval "cli-plan-plan-2.9" "user can accept changes"

  @cli-plan-plan-2.9
  Scenario: the eval of the user accepting changes passes with the gg under test
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}]
      """
    Then the eval harness's eval "cli-plan-plan-2.9" passes with the gg under test and the fake model

  @cli-plan-plan-2.9
  Scenario: the eval of the user accepting changes fails with a gg that does nothing
    Then the eval harness's eval "cli-plan-plan-2.9" fails with a gg that does nothing

  @cli-plan-plan-2.10
  Scenario: the evals have an eval of the user rejecting changes
    Then the eval harness has the eval "cli-plan-plan-2.10" "user can reject changes"

  @cli-plan-plan-2.10
  Scenario: the eval of the user rejecting changes passes with the gg under test
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}]
      """
    Then the eval harness's eval "cli-plan-plan-2.10" passes with the gg under test and the fake model

  @cli-plan-plan-2.10
  Scenario: the eval of the user rejecting changes fails with a gg that does nothing
    Then the eval harness's eval "cli-plan-plan-2.10" fails with a gg that does nothing

  @cli-plan-plan-2.11
  Scenario: the evals have an eval verifying that the output of gg plan matches its template
    Then the eval harness has the eval "cli-plan-plan-2.11" "plan output matches `./output.tpl`"
    And the eval harness checks gg plan output against "specs/cli/plan/output.tpl"
    And the eval harness runs gg with the arguments "plan --fix"
    And the eval harness runs gg with the arguments "plan"

  @cli-plan-plan-2.11
  Scenario: the eval accepts gg plan output that matches the template
    Then the eval harness accepts as gg plan output:
      """
      gg will suggest the following fixes.
      Fix actions are indicated with the following symbols:
        ~ replace
        - delete

        # specs/greet.md 1.1 will be replaced
        ~ - 1.1 prints "hello world" when run
          -> - 1.1 prints hello world

      Accept? (y/n/a) 
        # specs/greet.md 1.2 will be deleted

      Accept? (y/n/a) 
      Lint: 1 changed, 1 rejected, 0 previously passing (ignored).

      Plan failed. Edit the rejected specs, then run gg plan again:
        - specs/greet.md 1.2

      $ gg state ls

      specs/greet.md:1.1  planned
      specs/greet.md:1.2  added

      0 modified, 1 added, 3 planned, 0 removed, 0 applied
      """
    And the eval harness accepts as gg plan output:
      """
      No fixes suggested. Specs pass plan.

      Lint: 0 changed, 0 rejected, 3 previously passing (ignored).

      $ gg state ls

      specs/greet.md:1    planned
      specs/greet.md:1.1  planned
      specs/greet.md:2.1  planned

      0 modified, 0 added, 3 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-2.11
  Scenario Outline: the eval rejects gg plan output that does not match the template
    Then the eval harness rejects as gg plan output "<output>"

    Examples:
      | output                                                                                                    |
      | \nNo fixes suggested. Specs pass plan.\n\nLint: 1 changed, 0 rejected, 3 previously passing (ignored).\n\n$ gg state ls\n\n0 modified, 0 added, 3 planned, 0 removed, 0 applied |
      | \nNo fixes suggested.\n\nLint: 0 changed, 0 rejected, 3 previously passing (ignored).\n\n$ gg state ls\n\n0 modified, 0 added, 3 planned, 0 removed, 0 applied |
      | \nNo fixes suggested. Specs pass plan.\n\nLint: 0 changed, 0 rejected, 3 previously passing (ignored).\n\n$ gg state ls\n\n0 modified, 0 added, 3 planned, 0 removed, 0 applied\nmore |
      | []\n\nNo fixes suggested. Specs pass plan.\n\nLint: 0 changed, 0 rejected, 3 previously passing (ignored).\n\n$ gg state ls\n\n0 modified, 0 added, 3 planned, 0 removed, 0 applied |
      | \ngg will suggest the following fixes.\n\nLint: 0 changed, 0 rejected, 0 previously passing (ignored).\n\n$ gg state ls\n\n0 modified, 0 added, 3 planned, 0 removed, 0 applied |
      | \nNo fixes suggested. Specs pass plan.\n\nLint: 0 changed, 0 rejected, 3 previously passing (ignored).\n\nPlan failed. Edit the rejected specs, then run gg plan again:\n  - specs/greet.md 1.2\n\n$ gg state ls\n\n0 modified, 0 added, 3 planned, 0 removed, 0 applied |
      | \ngg will suggest the following fixes.\nFix actions are indicated with the following symbols:\n  ~ replace\n  - delete\n\n  # specs/greet.md 1.2 will be deleted\n\nAccept? (y/n/a) \nLint: 0 changed, 1 rejected, 0 previously passing (ignored).\n\n$ gg state ls\n\nspecs/greet.md:1.2  added\n\n0 modified, 1 added, 3 planned, 0 removed, 0 applied |
      | \nNo fixes suggested. Specs pass plan.\n\nLint: 0 changed, 0 rejected, 3 previously passing (ignored). |
      | \nNo fixes suggested. Specs pass plan.\n\nLint: 0 changed, 0 rejected, 3 previously passing (ignored).\n\n0 modified, 0 added, 3 planned, 0 removed, 0 applied |
      | \nNo fixes suggested. Specs pass plan.\n\nLint: 0 changed, 0 rejected, 3 previously passing (ignored).\n\n$ gg state ls\n\nspecs/greet.md:1.2  added\n\n0 modified, 1 added, 3 planned, 0 removed, 0 applied |

  @cli-plan-plan-2.11
  Scenario: the eval of the output of gg plan passes with the gg under test
    Given a fake model that replies in turn:
      | [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}] |
      | []                                                                         |
    Then the eval harness's eval "cli-plan-plan-2.11" passes with the gg under test and the fake model

  @cli-plan-plan-2.11
  Scenario: the eval of the output of gg plan fails with a gg that does nothing
    Then the eval harness's eval "cli-plan-plan-2.11" fails with a gg that does nothing

  @cli-plan-plan-2.12
  Scenario: the evals have an eval of gg plan outputting everything with --verbose
    Then the eval harness has the eval "cli-plan-plan-2.12" "plan output outputs everything with --verbose"
    And the eval harness runs gg with the arguments "plan --verbose"

  @cli-plan-plan-2.12
  Scenario: the eval of --verbose passes with the gg under test
    Given a fake model that in turn:
      | thinks |      |
      | calls  | read |
      | says   | []   |
    Then the eval harness's eval "cli-plan-plan-2.12" passes with the gg under test and the fake model

  @cli-plan-plan-2.12
  Scenario: the eval of --verbose fails with a gg that does nothing
    Then the eval harness's eval "cli-plan-plan-2.12" fails with a gg that does nothing

  @cli-plan-plan-2.13
  Scenario: the evals have an eval of gg plan suggesting fixes only with --fix
    Then the eval harness has the eval "cli-plan-plan-2.13" "only provides auto suggestions when --fix flag is provided"
    And the eval harness runs gg with the arguments "plan --fix"

  @cli-plan-plan-2.13
  Scenario: the eval of suggesting fixes only with --fix passes with the gg under test
    Given a fake model that replies in turn:
      | [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}] |
      | [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}] |
    Then the eval harness's eval "cli-plan-plan-2.13" passes with the gg under test and the fake model

  @cli-plan-plan-2.13
  Scenario: the eval of suggesting fixes only with --fix fails with a gg that does nothing
    Then the eval harness's eval "cli-plan-plan-2.13" fails with a gg that does nothing

  @cli-plan-plan-2.14
  Scenario: gg plan tells herdr it is working, then done, when it runs in herdr
    Given gg runs in a herdr terminal
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And herdr was told gg is "working", then "done"
    And stdout mentions "No fixes suggested. Specs pass plan."
    And stderr is empty

  @cli-plan-plan-2.14
  Scenario: gg plan tells herdr it is done when plan fails
    Given gg runs in a herdr terminal
    And a fake model that fails with "boom"
    When I run "gg plan"
    Then the exit code is 1
    And herdr was told gg is "working", then "done"

  @cli-plan-plan-2.14
  Scenario: gg plan tells herdr it needs input while it asks to accept a change, then working, then done
    Given gg runs in a herdr terminal
    And a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg plan --fix" and press "n"
    Then the exit code is 1
    And herdr was told gg is, in turn:
      | working     |
      | needs input |
      | working     |
      | done        |

  @cli-plan-plan-2.14
  Scenario: the evals have an eval of gg plan notifying herdr when working and when done or needs input
    Then the eval harness has the eval "cli-plan-plan-2.14" "notifies herdr when working and when done or needs input"

  @cli-plan-plan-2.14
  Scenario: the eval of gg plan notifying herdr passes with the gg under test
    Given a fake model whose plan output is:
      """
      []
      """
    Then the eval harness's eval "cli-plan-plan-2.14" passes with the gg under test and the fake model

  @cli-plan-plan-2.14
  Scenario: the eval of gg plan notifying herdr fails with a gg that does nothing
    Then the eval harness's eval "cli-plan-plan-2.14" fails with a gg that does nothing

  @cli-plan-plan-1.9.1
  Scenario: the plan skill lists the drifted specs with the running gg, whatever gg the project builds
    Given a file "result/bin/gg" containing:
      """
      not the gg that runs the skill
      """
    And a fake model that in turn:
      | runs | "${GG_BIN:-result/bin/gg}" state ls |
      | says | []                                  |
    When I run "gg plan"
    Then the exit code is 0
    And the model was told "specs/a.md:1.1  added"
    And the model was told "0 modified, 3 added, 0 planned, 0 removed, 0 applied"

  @cli-plan-plan-1.16
  Scenario: a rejected change leaves its item drifted, as it was, for the user to edit by hand
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg state add specs/a.md 1.3"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two things, edited
      """
    And I run "gg plan --fix" and press "n"
    Then the exit code is 1
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two things, edited
      """
    When I run "gg state ls"
    Then stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  planned
      specs/a.md:1.2  planned
      specs/a.md:1.3  added

      0 modified, 1 added, 2 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-1.17
  Scenario: gg plan names each rejected item when it exits
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.2", "suggestedFix": "- 1.2 another"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "gg plan --fix" and press "nyn"
    Then the exit code is 1
    And stderr is empty
    And stdout mentions:
      """
      Lint: 1 changed, 2 rejected, 0 previously passing (ignored).

      Plan failed. Edit the rejected specs, then run gg plan again:
        - specs/a.md 1.1
        - specs/a.md 1.3
      """
    And stdout does not mention "  - specs/a.md 1.2"

  @cli-plan-plan-1.17
  Scenario: gg plan names no item when it rejects none
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg plan --fix" and press "y"
    Then the exit code is 0
    And stdout does not mention "Plan failed."

  @cli-plan-plan-1.18
  Scenario: gg plan exits zero when gg state ls lists no added or modified items
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "gg plan --fix" and press "y"
    Then the exit code is 0
    When I run "gg state ls"
    Then stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  planned
      specs/a.md:1.2  planned

      0 modified, 0 added, 2 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-1.18
  Scenario Outline: gg plan exits non-zero while gg state ls lists added or modified items
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "<command>" and press "n"
    Then the exit code is 1
    When I run "gg state ls"
    Then stdout mentions "specs/a.md:1.3  added"

    Examples:
      | command       |
      | gg plan --fix |
      | gg plan       |

  @cli-plan-plan-1.19
  Scenario: gg plan applies a change only to the item the skill identified, not to another item with the same number
    Given a file "specs/a.md" containing:
      """
      # a
      ## 1. requirements
      # tech stack
      - 1.1 typescript
      - 1.2 one thing
      # coding
      - 1.1 tests
      - 1.2 one thing
      """
    And a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.2", "specPath": "coding", "suggestedFix": ""}]
      """
    When I run "gg plan --fix" and press "y"
    Then the exit code is 0
    And stderr is empty
    And the file "specs/a.md" contains:
      """
      # a
      ## 1. requirements
      # tech stack
      - 1.1 typescript
      - 1.2 one thing
      # coding
      - 1.1 tests
      """
    And the lockfile locks the items under their paths:
      | specs/a.md | a          | 1   |
      | specs/a.md | tech stack | 1.1 |
      | specs/a.md | coding     | 1.1 |
      | specs/a.md | tech stack | 1.2 |
    When I run "gg state ls --all"
    Then stdout, after the blank line it starts with, is:
      """
      specs/a.md:1    planned
      specs/a.md:1.1  planned
      specs/a.md:1.1  planned
      specs/a.md:1.2  planned

      0 modified, 0 added, 4 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-1.19
  Scenario: gg plan applies no change that does not say which of the items with its number it is for
    Given a file "specs/a.md" containing:
      """
      # a
      # tech stack
      - 1.1 typescript
      # coding
      - 1.1 tests
      """
    And a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 rust"}]
      """
    When I run "gg plan --fix" and press "y"
    Then the exit code is 1
    And stderr mentions "fix does not apply to specs/a.md 1.1"
    And the file "specs/a.md" contains:
      """
      # a
      # tech stack
      - 1.1 typescript
      # coding
      - 1.1 tests
      """

  @cli-plan-plan-1.19
  Scenario: the plan skill identifies an item whose number its file repeats by its path
    Then the skill "plan" mentions "`specPath`: the headings and parent items the item sits under"
    And the skill "plan" mentions "gg applies the fix to that item only, never to another item of the same number"
    And the skill "plan" has the file "schema.json", which allows "specPath"

  @cli-plan-plan-2.4
  Scenario: the eval of accepting every change fails when plan applies the change to the wrong item
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/specs.md", "specNumber": "1.2", "suggestedFix": ""}]
      """
    Then the eval harness's eval "cli-plan-plan-2.4" fails with the gg under test and the fake model

  @cli-plan-plan-2.15
  Scenario: the evals have an eval of rejecting a change leaving its item drifted
    Then the eval harness has the eval "cli-plan-plan-2.15" "rejecting a change makes plan exit non-zero and leaves that item listed by `gg state ls`"
    And the eval harness runs gg with the arguments "state ls"

  @cli-plan-plan-2.15
  Scenario: the eval of rejecting a change passes with the gg under test
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}]
      """
    Then the eval harness's eval "cli-plan-plan-2.15" passes with the gg under test and the fake model

  @cli-plan-plan-2.15
  Scenario: the eval of rejecting a change fails with a gg that does nothing
    Then the eval harness's eval "cli-plan-plan-2.15" fails with a gg that does nothing

  @cli-plan-plan-2.16
  Scenario: the evals have an eval of accepting a deletion among repeated item numbers
    Then the eval harness has the eval "cli-plan-plan-2.16" "accepting a deletion in a file with repeated item numbers leaves the other items locked"
    And the eval harness runs gg with the arguments "state ls --all"

  @cli-plan-plan-2.16
  Scenario: the eval of accepting a deletion among repeated item numbers passes with the gg under test
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/specs.md", "specNumber": "1.2", "specPath": "coding", "suggestedFix": ""}]
      """
    Then the eval harness's eval "cli-plan-plan-2.16" passes with the gg under test and the fake model

  @cli-plan-plan-2.16
  Scenario: the eval of accepting a deletion among repeated item numbers fails when no deletion is suggested
    Given a fake model whose plan output is:
      """
      []
      """
    Then the eval harness's eval "cli-plan-plan-2.16" fails with the gg under test and the fake model

  @cli-plan-plan-2.16
  Scenario: the eval of accepting a deletion among repeated item numbers fails with a gg that does nothing
    Then the eval harness's eval "cli-plan-plan-2.16" fails with a gg that does nothing

  @cli-plan-plan-1.20
  Scenario: gg plan leaves in the lockfile, as removed, the items whose spec no longer exists
    Given a file "specs/b.md" containing:
      """
      # b
      - 1.1 bee
      """
    And a file "tests/bdd/features/b.feature" containing:
      """
      Feature: b
      """
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I run "gg state add specs/b.md 1.1"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    And the file "specs/b.md" is deleted
    And I run "gg plan"
    Then the exit code is 0
    And stderr is empty
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
      | specs/b.md | 1.1 |
    When I run "gg state ls"
    Then stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  planned
      specs/a.md:1.2  planned
      specs/a.md:1.3  removed
      specs/b.md:1.1  removed

      0 modified, 0 added, 2 planned, 2 removed, 0 applied
      """

  @cli-plan-plan-1.20
  Scenario: gg plan keeps in the lockfile the items whose spec still exists
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg plan"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |

  @cli-plan-plan-1.21
  Scenario: gg plan ends its stdout with the output of gg state ls when the specs pass
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And stdout ends with the output of "gg state ls"
    And stdout mentions:
      """
      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).

      $ gg state ls

      specs/a.md:1.1  planned
      specs/a.md:1.2  planned
      specs/a.md:1.3  planned

      0 modified, 0 added, 3 planned, 0 removed, 0 applied
      """

  @cli-plan-plan-1.21
  Scenario Outline: gg plan ends its stdout with the output of gg state ls when plan fails
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "<command>" and press "n"
    Then the exit code is 1
    And stdout ends with the output of "gg state ls"
    And stdout mentions:
      """
      $ gg state ls

      specs/a.md:1.1  planned
      specs/a.md:1.2  planned
      specs/a.md:1.3  added

      0 modified, 1 added, 2 planned, 0 removed, 0 applied
      """

    Examples:
      | command       |
      | gg plan --fix |
      | gg plan       |

  @cli-plan-plan-1.21
  Scenario: gg plan --verbose ends its stdout with the output of gg state ls
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan --verbose"
    Then the exit code is 0
    And stdout ends with the output of "gg state ls"

  @cli-plan-plan-1.22
  Scenario: gg plan has the bdd skill update the scenarios of the modified items that pass plan
    Given a fake model that replies in turn:
      | []   |
      | done |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 another
      - 1.3 two things
      """
    And I run "gg plan"
    Then the exit code is 0
    And stderr is empty
    And the model was asked 2 times
    And the model was asked, in its request 2, to follow the skill "bdd" for the scenarios of:
      | specs/a.md | 1.2 | modified |

  @cli-plan-plan-1.22
  Scenario: gg plan has the bdd skill add scenarios for the added items that pass plan
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two things
      - 1.4 more things
      """
    And a fake model that replies in turn:
      | []   |
      | done |
    When I run "gg plan"
    Then the exit code is 0
    And stderr is empty
    And the model was asked 2 times
    And the model was asked, in its request 2, to follow the skill "bdd" for the scenarios of:
      | specs/a.md | 1.4 | added |

  @cli-plan-plan-1.22
  Scenario: gg plan does not have the bdd skill add scenarios for added items the bdd already has scenarios for
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And the model was asked 1 time

  @cli-plan-plan-1.22
  Scenario: gg plan does not have the bdd skill update the scenarios of an item whose change was rejected
    Given a fake model whose plan output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.2", "suggestedFix": "- 1.2 another"}]
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 other things
      - 1.3 two things
      """
    And I run "gg plan --fix" and press "n"
    Then the exit code is 1
    And the model was asked 1 time
    And the model was never asked to follow the skill "bdd"

  @cli-plan-plan-1.22
  Scenario: the bdd skill updates the scenarios of modified items and adds scenarios for added items
    Then the skill "bdd" mentions "A modified item: rewrite the scenarios tagged with it so they match its text now"
    And the skill "bdd" mentions "An added item: add scenarios tagged with it"
    And the skill "bdd" mentions "Edit only the scenarios of the items listed; leave every other scenario as it is."

  @cli-plan-plan-1.23
  Scenario: gg plan applies an accepted fix that replaces one item with several
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two\\n- 1.4 things"}] |
      | []                                                                                           |
      | done                                                                                        |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two things at once
      """
    And I run "gg plan --fix" and press "y"
    Then the exit code is 0
    And stderr is empty
    And I was prompted with "Accept? (y/n/a)" 1 time
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two
      - 1.4 things
      """
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
      | specs/a.md | 1.4 |
    And the model was asked, in its request 3, to follow the skill "bdd" for the scenarios of:
      | specs/a.md | 1.3 | modified |
      | specs/a.md | 1.4 | added    |
    When I run "gg state ls"
    Then stdout mentions "0 modified, 0 added, 4 planned, 0 removed, 0 applied"

  @cli-plan-plan-1.23
  Scenario: gg plan leaves the other items as they are when a fix replaces one item with several
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one\\n- 1.4 thing"}] |
      | []                                                                                          |
      | done                                                                                       |
    When I run "gg plan --fix" and press "y"
    Then the exit code is 0
    And stderr is empty
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one
      - 1.4 thing
      - 1.2 other
      - 1.3 two things
      """

  @cli-plan-plan-1.24
  Scenario: gg plan writes a prompt for an eval item that has none to tests/evals/evals.json, named as bdd tags do
    Given a file "specs/a.md" containing:
      """
      # a

      ## 1. requirements
      - 1.1 one thing

      ## 2. evals
      - 2.1 does one thing well
      """
    And a file "tests/bdd/features/a.feature" containing:
      """
      Feature: a

        @a-1.1
        Scenario: one thing

        @a-2.1
        Scenario: eval 2.1
      """
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And the file "tests/evals/evals.json" mentions "a-2.1"
    And the file "tests/evals/evals.json" mentions "prompt"
    And the file "tests/evals/evals.json" does not mention "a-1.1"

  @cli-plan-plan-1.24
  Scenario: gg plan keeps the prompt tests/evals/evals.json already gives an eval item
    Given a file "specs/a.md" containing:
      """
      # a

      ## 1. requirements
      - 1.1 one thing

      ## 2. evals
      - 2.1 does one thing well
      """
    And a file "tests/bdd/features/a.feature" containing:
      """
      Feature: a

        @a-1.1
        Scenario: one thing

        @a-2.1
        Scenario: eval 2.1
      """
    And a file "tests/evals/evals.json" containing:
      """
      {"evals": [{"id": 1, "spec": "a-2.1", "prompt": "do the one thing and report it"}]}
      """
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And the file "tests/evals/evals.json" mentions "do the one thing and report it"

  @cli-plan-plan-1.24
  Scenario: gg plan writes a prompt only for the eval items tests/evals/evals.json gives none
    Given a file "specs/a.md" containing:
      """
      # a

      ## 1. requirements
      - 1.1 one thing

      ## 2. evals
      - 2.1 does one thing well
      - 2.2 does another thing well
      """
    And a file "tests/bdd/features/a.feature" containing:
      """
      Feature: a

        @a-1.1
        Scenario: one thing

        @a-2.1
        Scenario: eval 2.1

        @a-2.2
        Scenario: eval 2.2
      """
    And a file "tests/evals/evals.json" containing:
      """
      {"evals": [{"id": 1, "spec": "a-2.1", "prompt": "do the one thing and report it"}]}
      """
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And the file "tests/evals/evals.json" mentions "do the one thing and report it"
    And the file "tests/evals/evals.json" mentions "a-2.2"

  @cli-plan-plan-2.17
  Scenario: the evals have an eval of plan output ending with the output of gg state ls
    Then the eval harness has the eval "cli-plan-plan-2.17" "plan output ends with the output of `gg state ls`, on a clean plan and on one with a rejected change"
    And the eval harness runs gg with the arguments "plan"
    And the eval harness runs gg with the arguments "plan --fix"
    And the eval harness runs gg with the arguments "state ls"

  @cli-plan-plan-2.17
  Scenario: the eval of plan output ending with the output of gg state ls passes with the gg under test
    Given a fake model that replies in turn:
      | []                                                                         |
      | [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}] |
    Then the eval harness's eval "cli-plan-plan-2.17" passes with the gg under test and the fake model

  @cli-plan-plan-2.17
  Scenario: the eval of plan output ending with the output of gg state ls fails when plan rejects no change
    Given a fake model whose plan output is:
      """
      []
      """
    Then the eval harness's eval "cli-plan-plan-2.17" fails with the gg under test and the fake model

  @cli-plan-plan-2.17
  Scenario: the eval of plan output ending with the output of gg state ls fails with a gg that does nothing
    Then the eval harness's eval "cli-plan-plan-2.17" fails with a gg that does nothing

  @cli-plan-plan-2.18
  Scenario: the evals have an eval of accepting a fix that splits an item into two
    Then the eval harness has the eval "cli-plan-plan-2.18" "accepting a fix that splits an item holding two behaviours into two items leaves both locked"
    And the eval harness runs gg with the arguments "plan --fix"
    And the eval harness runs gg with the arguments "state ls --all"

  @cli-plan-plan-2.18
  Scenario: the eval of accepting a fix that splits an item passes with the gg under test
    Given a fake model that replies in turn:
      | [{"specFile": "specs/greet.md", "specNumber": "1.1", "suggestedFix": "- 1.1 prints hello world when run\\n- 1.3 exits zero when run"}] |
      | []                                                                                                                                   |
      | done                                                                                                                                |
    Then the eval harness's eval "cli-plan-plan-2.18" passes with the gg under test and the fake model

  @cli-plan-plan-2.18
  Scenario: the eval of accepting a fix that splits an item fails when no split is suggested
    Given a fake model whose plan output is:
      """
      []
      """
    Then the eval harness's eval "cli-plan-plan-2.18" fails with the gg under test and the fake model

  @cli-plan-plan-2.18
  Scenario: the eval of accepting a fix that splits an item fails with a gg that does nothing
    Then the eval harness's eval "cli-plan-plan-2.18" fails with a gg that does nothing
