Feature: gg lint

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two things
      """

  @lint-lint-1.1
  Scenario: gg lint runs the lint skill non-interactively, with an agent of the pi sdk
    Given a fake claude on the PATH
    And a fake model whose lint output is:
      """
      []
      """
    When I run "gg lint"
    Then the exit code is 0
    And the model was asked to follow the skill "lint" with its file "schema.json"
    And claude was not run

  @lint-lint-1.1
  Scenario: gg lint reads the fixes in the skill's json output
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg lint --fix" and press "n"
    Then the exit code is 0
    And stdout mentions "specs/a.md"
    And stdout mentions "- 1.1 one thing"
    And stdout mentions "- 1.1 one "

  @lint-lint-1.1
  Scenario: gg lint passes without asking anything when the skill's output is an empty array
    Given a fake model whose lint output is:
      """
      []
      """
    When I run "gg lint"
    Then the exit code is 0
    And I was prompted with "Accept? (y/n)" 0 times
    And stdout mentions "No fixes suggested. Specs pass lint."
    And stderr is empty

  @lint-lint-1.1
  Scenario: gg lint fails when the skill's output is not json
    Given a fake model whose lint output is:
      """
      FAIL: specs/a.md 1.1 can be simplified
      """
    When I run "gg lint --fix" and press "y"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "invalid lint output"

  @lint-lint-1.2
  Scenario: gg lint prompts the user to accept or reject each suggested change
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg lint --fix" and press "yn"
    Then the exit code is 0
    And I was prompted with "Accept? (y/n)" 2 times
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one
      - 1.2 other
      - 1.3 two things
      """

  @lint-lint-1.2
  Scenario: only y or n answers the prompt
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg lint --fix" and press "xn y"
    Then the exit code is 0
    And I was prompted with "Accept? (y/n)" 2 times
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two
      """

  @lint-lint-1.3
  Scenario: gg applies accepted changes itself, without running the agent again
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "gg lint --fix" and press "yy"
    Then the exit code is 0
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one
      - 1.2 other
      """
    And the model was asked 1 time

  @lint-lint-1.3
  Scenario: gg lint fails when an accepted change does not apply
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.4", "suggestedFix": "- 1.4 gone"}]
      """
    When I run "gg lint --fix" and press "y"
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

  @lint-lint-1.4
  Scenario: gg lint leaves the lockfile as it is when no spec has drifted and no change is suggested
    Given a fake model whose lint output is:
      """
      []
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I remember the lockfile
    And I run "gg lint"
    Then the exit code is 0
    And the lockfile is as I remembered it

  @lint-lint-1.4
  Scenario: gg lint updates the lockfile as gg state add and gg state rm do
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg state add specs/a.md 1.3"
    And I run "gg lint --fix" and press "yn"
    And I remember the lockfile
    Then the exit code is 0
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I run "gg state rm specs/a.md 1.3"
    Then the exit code is 0
    And the lockfile is as I remembered it

  @lint-lint-1.4
  Scenario: gg lint leaves the lockfile as it is when lint fails
    Given a file "specs.lock" containing:
      """
      {"specs": []}
      """
    And a fake model whose lint output is:
      """
      FAIL: specs/a.md 1.1 can be simplified
      """
    When I run "gg lint"
    Then the exit code is 1
    And the file "specs.lock" contains:
      """
      {"specs": []}
      """

  @lint-lint-1.5
  Scenario: gg lint adds an item to the lockfile when its change is accepted
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg lint --fix" and press "y"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
    When I run "gg state ls --all"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  unchanged
      specs/a.md:1.2  unchanged
      specs/a.md:1.3  unchanged

      0 modified, 0 added, 3 unchanged
      """

  @lint-lint-1.5
  Scenario: gg lint adds an item whose change is accepted as it is after the change, in place of what the lockfile held for it
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg state add specs/a.md 1.1"
    And I remember the lockfile
    And I run "gg lint --fix" and press "y"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
    And the specHash of "specs/a.md" item "1.1" has changed

  @lint-lint-1.6
  Scenario: gg lint removes an item from the lockfile when its change is rejected
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg lint --fix" and press "n"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |

  @lint-lint-1.6
  Scenario: gg lint removes an item from the lockfile when the item is deleted
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I run "gg lint --fix" and press "y"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |

  @lint-lint-1.6
  Scenario: gg lint removes an item from the lockfile when its deletion is rejected
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I run "gg lint --fix" and press "n"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |

  @lint-lint-1.6
  Scenario: gg lint rejects a change to an item the lockfile does not hold without failing
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I remember the lockfile
    And I run "gg lint --fix" and press "n"
    Then the exit code is 0
    And stderr is empty
    And the lockfile is as I remembered it

  @lint-lint-1.7
  Scenario: gg lint adds every added item without a suggested change to the lockfile
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg lint --fix" and press "n"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |

  @lint-lint-1.7
  Scenario: gg lint adds every modified item without a suggested change to the lockfile, as it is now
    Given a fake model whose lint output is:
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
    And I run "gg lint --fix" and press "y"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
    And the specHash of "specs/a.md" item "1.2" has changed
    And the specHash of "specs/a.md" item "1.3" has not changed

  @lint-lint-1.7
  Scenario: gg lint adds every drifted item to the lockfile when no change is suggested
    Given a fake model whose lint output is:
      """
      []
      """
    When I run "gg lint"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
    When I run "gg state ls"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      0 modified, 0 added, 3 unchanged
      """

  @lint-lint-1.8
  Scenario Outline: the agent gg lint runs may not edit the specs, src or tests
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
    When I run "gg lint"
    Then the exit code is 0
    And the file "<file>" does not mention "edited by the agent"
    And the model was told "<dir>/ is protected"

    Examples:
      | file        | dir   |
      | specs/a.md  | specs |
      | src/main.ts | src   |
      | test/a.txt  | test  |
      | tests/a.txt | tests |

  @lint-lint-1.8
  Scenario Outline: the agent gg lint runs may not write new files to the specs, src or tests
    Given a fake model that in turn:
      | writes | <file> |
      | says   | []     |
    When I run "gg lint"
    Then the exit code is 0
    And the file "<file>" does not exist
    And the model was told "<dir>/ is protected"

    Examples:
      | file           | dir   |
      | specs/new.md   | specs |
      | ./src/new.ts   | src   |
      | test/new.txt   | test  |
      | tests/new.txt  | tests |

  @lint-lint-1.10
  Scenario: gg lint shows each suggested fix, asks to accept it, and ends with a summary
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 reads it's json output
      - 1.2 other
      - 2.3 shows one suggested change at a time
      """
    And a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 reads its json output"},
       {"specFile": "specs/a.md", "specNumber": "2.3", "suggestedFix": ""}]
      """
    When I run "gg lint --fix" and press "yn"
    Then the exit code is 0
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

      Accept? (y/n) y

        # specs/a.md 2.3 will be deleted

      Accept? (y/n) n

      Lint: 1 changed, 1 rejected, 0 previously passing (ignored).
      """

  @lint-lint-1.10
  Scenario: gg lint says so when there is nothing to fix
    Given a fake model whose lint output is:
      """
      []
      """
    When I run "gg lint"
    Then the exit code is 0
    And stderr is empty
    And the terminal, with the keys I pressed, shows:
      """

      No fixes suggested. Specs pass lint.

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).
      """

  @lint-lint-1.10
  Scenario: the summary counts the specs that passed before and have not changed as previously passing
    Given a fake model whose lint output is:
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
    And I run "gg lint"
    Then the exit code is 0
    And the terminal, with the keys I pressed, shows:
      """

      No fixes suggested. Specs pass lint.

      Lint: 0 changed, 0 rejected, 2 previously passing (ignored).
      """

  @lint-lint-1.10
  Scenario: gg lint shows one suggested fix at a time, as each is answered
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I start "gg lint --fix"
    Then stdout shows "- 1.1 one thing" and then "Accept? (y/n)"
    And stdout does not yet show "- 1.3 two things"
    When I press "y"
    Then stdout shows "- 1.3 two things" and then "Accept? (y/n)"
    When I press "n"
    Then gg finishes with exit code 0
    And I was prompted with "Accept? (y/n)" 2 times
    And stdout mentions "Lint: 1 changed, 1 rejected, 0 previously passing (ignored)."

  @lint-lint-1.11
  Scenario: gg lint writes nothing to stderr when lint does not fail
    Given a fake model that in turn:
      | thinks |                                                                                  |
      | calls  | read                                                                             |
      | runs   | echo careful >&2                                                                 |
      | says   | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}, {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}] |
    When I run "gg lint --fix" and press "yn"
    Then the exit code is 0
    And stderr is empty

  @lint-lint-1.11
  Scenario: gg lint says why on stderr when lint fails
    Given a fake model that fails with "boom"
    When I run "gg lint"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "gg: failed to lint"
    And stderr mentions "boom"

  @lint-lint-1.10 @lint-lint-1.11
  Scenario: gg lint shows no progress while the agent runs
    Given a fake model that in turn:
      | thinks |            |
      | calls  | read       |
      | calls  | grep       |
      | runs   | git status |
      | thinks |            |
      | says   | []         |
    When I run "gg lint"
    Then the exit code is 0
    And stderr is empty
    And the terminal, with the keys I pressed, shows:
      """

      No fixes suggested. Specs pass lint.

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).
      """

  @lint-lint-3.1
  Scenario: gg lint without a flag lists the specs failing lint, without suggesting fixes
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg lint" and press "yy"
    Then the exit code is 1
    And I was prompted with "Accept? (y/n)" 0 times
    And stdout does not mention "->"
    And the terminal, with the keys I pressed, shows:
      """

      gg found the following specs failing lint:

        # specs/a.md 1.1 fails lint
        - 1.1 one thing

        # specs/a.md 1.3 fails lint
        - 1.3 two things

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).
      """
    And stderr mentions "run `gg lint --fix` to fix them"
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two things
      """
    And the lockfile locks the items:
      | specs/a.md | 1.2 |

  @lint-lint-3.1
  Scenario: gg lint without a flag passes when it finds nothing
    Given a fake model whose lint output is:
      """
      []
      """
    When I run "gg lint"
    Then the exit code is 0
    And stderr is empty
    And stdout mentions "No fixes suggested. Specs pass lint."

  @lint-lint-3.2 @lint-lint-3.2.1
  Scenario: gg lint --fix runs the fixing workflow
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg lint --fix" and press "yn"
    Then the exit code is 0
    And stderr is empty
    And I was prompted with "Accept? (y/n)" 2 times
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

  @lint-lint-3.2
  Scenario: gg lint takes no other flag
    Given a fake model whose lint output is:
      """
      []
      """
    When I run "gg lint --nope"
    Then the exit code is 2
    And the model was not asked

  @lint-lint-3.3 @lint-lint-3.3.1
  Scenario: gg lint --verbose logs all output
    Given a fake model that in turn:
      | thinks |            |
      | calls  | read       |
      | calls  | grep       |
      | runs   | git status |
      | says   | []         |
    When I run "gg lint --verbose"
    Then the exit code is 0
    And stdout is:
      """
      []

      No fixes suggested. Specs pass lint.

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).
      """
    And the running log on stderr is:
      """
      thinking ...
      reading 1 file ...
      searching for 1 pattern ...
      bash(git status) ...
      """

  @lint-lint-3.3 @lint-lint-3.3.1
  Scenario: gg lint --verbose logs what the agent says before its output
    Given a fake model that in turn:
      | says | I'll check the specs. |
      | runs | true                  |
      | says | []                    |
    When I run "gg lint --verbose"
    Then the exit code is 0
    And stdout is:
      """
      I'll check the specs.
      []

      No fixes suggested. Specs pass lint.

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).
      """

  @lint-lint-1.9 @lint-lint-1.9.1
  Scenario: the lint skill lints every spec when there is no lockfile, as gg state ls shows them all as added
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    When the skill "lint" looks for the specs that have drifted with "gg state ls"
    Then the skill "lint" lints the specs:
      | specs/a.md | 1.1 | added |
      | specs/a.md | 1.2 | added |

  @lint-lint-1.9 @lint-lint-1.9.1
  Scenario: the lint skill lints nothing when every spec is in the lockfile
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And the skill "lint" looks for the specs that have drifted with "gg state ls"
    Then the skill "lint" has no specs to lint

  @lint-lint-1.9 @lint-lint-1.9.1
  Scenario: the lint skill only lints the specs gg state ls shows as drifted from the lockfile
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
    And the skill "lint" looks for the specs that have drifted with "gg state ls"
    Then the skill "lint" lints the specs:
      | specs/a.md | 1.2 | modified |
      | specs/a.md | 1.3 | modified |
      | specs/b.md | 1.1 | added    |

  @lint-lint-1.9.2 @lint-lint-1.9.3
  Scenario: the lint skill checks each linted spec against the existing specs, across files
    Then the skill "lint" mentions "Read every `specs/**/*.md` in full"
    And the skill "lint" mentions "compare each item to lint against every existing item, locked or not, within a file and across files"

  @lint-lint-1.9.2 @lint-lint-1.9.3 @lint-lint-1.9.4
  Scenario Outline: the lint skill checks for <check>
    Then the skill "lint" mentions "<mention>"

    Examples:
      | check                           | mention             |
      | contradictions                  | **Contradiction.**  |
      | overlaps                        | **Overlap.**        |
      | wording that can be simplified  | **Simplification.** |

  @lint-lint-1.9.5
  Scenario: the lint skill checks each spec 5 times
    Then the skill "lint" mentions "Run the checks 5 times"
    And the skill "lint" mentions "Every item to lint is checked in each of the 5 runs"

  @lint-lint-1.9.6
  Scenario: the lint skill reports an item when at least 3 runs flag it
    Then the skill "lint" mentions "Keep an item only when at least 3 of the 5 runs flag it"

  @lint-lint-1.9.8
  Scenario: the lint skill suggests a fix only when the fix passes the checks in at least 4 runs
    Then the skill "lint" mentions "Check each fix 5 times"
    And the skill "lint" mentions "Suggest a fix only when at least 4 of its 5 runs pass"

  @lint-lint-1.9.9
  Scenario: the lint skill retries where necessary
    Then the skill "lint" mentions "Retry where necessary"
    And the skill "lint" mentions "A run that fails or returns nothing usable is run again"
    And the skill "lint" mentions "Otherwise redraft it and check it again"
    And the skill "lint" mentions "Output the schema hook rejects is corrected and returned again"

  @lint-lint-1.9.9
  Scenario: gg lint runs the lint skill again when a run errors
    Given a fake model that fails with "overloaded" once, then in turn:
      | says | [] |
    When I run "gg lint"
    Then the exit code is 0
    And stderr is empty
    And stdout mentions "No fixes suggested. Specs pass lint."

  @lint-lint-1.9.7 @lint-lint-1.9.9
  Scenario: gg lint has the lint skill answer again when the hook rejects its output
    Given a fake model that replies in turn:
      | PASS |
      | []   |
    When I run "gg lint"
    Then the exit code is 0
    And stderr is empty
    And the model was asked 2 times
    And the model was told "lint output must be only a JSON array matching the lint skill's schema.json"

  @lint-lint-1.9.7 @lint-lint-1.9.9
  Scenario: gg lint fails when the lint skill's output keeps not matching the schema
    Given a fake model whose lint output is:
      """
      PASS
      """
    When I run "gg lint"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "invalid lint output"
    And the model was asked 4 times

  @lint-lint-1.9.7 @lint-lint-1.9.10
  Scenario: gg lint's hook allows an empty array, which is a pass
    Given a fake model whose lint output is:
      """
      []
      """
    When I run "gg lint"
    Then the exit code is 0
    And the model was asked 1 time

  @lint-lint-1.9.7 @lint-lint-1.9.10
  Scenario: gg lint's hook allows fixes that match the schema
    Given a fake model whose lint output is:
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
    When I run "gg lint --fix" and press "nn"
    Then the exit code is 0
    And stderr is empty
    And the model was asked 1 time

  @lint-lint-1.9.7 @lint-lint-1.9.10
  Scenario Outline: gg lint's hook rejects output that does not match the schema
    Given a fake model that replies in turn:
      | <output> |
      | []       |
    When I run "gg lint"
    Then the exit code is 0
    And the model was asked 2 times
    And the model was told "lint output must be only a JSON array matching the lint skill's schema.json"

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

  @lint-lint-1.9.7 @lint-lint-1.9.10
  Scenario: the lint skill's Stop hook allows an empty array when claude runs the skill
    Then the project has a skill called "lint"
    When the skill "lint" outputs:
      """
      []
      """
    Then the hook allows it

  @lint-lint-1.9.7 @lint-lint-1.9.10
  Scenario: the lint skill's Stop hook allows fixes that match the schema when claude runs the skill
    When the skill "lint" outputs:
      """
      [
        {
          "specFile": "specs/features/gg/lint.md",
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

  @lint-lint-1.9.7 @lint-lint-1.9.10
  Scenario Outline: the lint skill's Stop hook rejects output that does not match the schema when claude runs the skill
    When the skill "lint" outputs:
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

  @lint-lint-1.12
  Scenario: the lint skill checks that feature specs match the format of the feature template
    Then the skill "lint" has the file "feature.tpl", which is the template "specs/scaffold/feature/feature.tpl"
    And the skill "lint" mentions "**Format.** Every feature spec matches the format of the feature template in [feature.tpl](feature.tpl)"
    And the skill "lint" mentions "Every spec file is a feature spec but `specs/specs.md`"

  @lint-lint-1.12
  Scenario: gg lint gives the agent the feature template to check feature specs against
    Given a fake model whose lint output is:
      """
      []
      """
    When I run "gg lint"
    Then the exit code is 0
    And the model was asked to follow the skill "lint" with its file "feature.tpl"
    And the model was asked to follow the skill "lint" with its file "schema.json"

  @lint-lint-1.12
  Scenario: gg lint fails a feature spec that does not match the format of the feature template
    Given a file "specs/b.md" containing:
      """
      # b

      prints b

      ## 1. requirements
      - 1.1 prints b

      ## 2. tests
      - 2.1 checks that b is printed
      """
    And a fake model whose lint output is:
      """
      [{"specFile": "specs/b.md", "specNumber": "2", "suggestedFix": "## 2. evals"}]
      """
    When I run "gg lint"
    Then the exit code is 1
    And stdout mentions "# specs/b.md 2 fails lint"
    And stdout mentions "## 2. tests"

  @lint-lint-2.1
  Scenario: the evals have an eval linting a spec file with no issues
    Then the eval harness has the eval "lint-lint-2.1" "can succesfully lint spec file with no issues"
    And the eval harness runs "mktemp" with "-d"
    And the eval harness runs gg with the arguments "lint"

  @lint-lint-2.1
  Scenario: the eval of linting a spec file with no issues passes when gg lint passes it
    Given a fake model whose lint output is:
      """
      []
      """
    Then the eval harness's eval "lint-lint-2.1" passes with the gg under test and the fake model

  @lint-lint-2.1
  Scenario: the eval of linting a spec file with no issues fails when gg lint suggests fixes
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "1.1", "suggestedFix": "- 1.1 prints hello world"}]
      """
    Then the eval harness's eval "lint-lint-2.1" fails with the gg under test and the fake model

  @lint-lint-2.1
  Scenario: the eval of linting a spec file with no issues fails with a gg that does nothing
    Then the eval harness's eval "lint-lint-2.1" fails with a gg that does nothing

  @lint-lint-2.2
  Scenario: the evals have an eval of the linter detecting a feature spec not matching the format
    Then the eval harness has the eval "lint-lint-2.2" "linter detects issue with feature spec not matching the format"

  @lint-lint-2.2
  Scenario: the eval of the format passes when gg lint flags the feature spec
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "2", "suggestedFix": "## 2. evals"}]
      """
    Then the eval harness's eval "lint-lint-2.2" passes with the gg under test and the fake model

  @lint-lint-2.2
  Scenario: the eval of the format fails when gg lint flags nothing
    Given a fake model whose lint output is:
      """
      []
      """
    Then the eval harness's eval "lint-lint-2.2" fails with the gg under test and the fake model

  @lint-lint-2.3
  Scenario: the evals have an eval of an accepted change updating the lockfile
    Then the eval harness has the eval "lint-lint-2.3" "accepting a suggested change updates the change into the lockfile"
    And the eval harness runs gg with the arguments "lint --fix"
    And the eval harness runs gg with the arguments "state ls --all"

  @lint-lint-2.3
  Scenario: the eval of an accepted change passes when the change is in the lockfile as it is now
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "1.1", "suggestedFix": "- 1.1 prints hello world when run"}]
      """
    Then the eval harness's eval "lint-lint-2.3" passes with the gg under test and the fake model

  @lint-lint-2.3
  Scenario: the eval of an accepted change fails when no change is suggested
    Given a fake model whose lint output is:
      """
      []
      """
    Then the eval harness's eval "lint-lint-2.3" fails with the gg under test and the fake model

  @lint-lint-2.4
  Scenario: the evals have an eval of accepting every change leaving nothing added or modified
    Then the eval harness has the eval "lint-lint-2.4" "after running with --fix and accepting every change, the lockfile has no added or modified items"
    And the eval harness runs gg with the arguments "lint --fix"
    And the eval harness runs gg with the arguments "state ls"

  @lint-lint-2.4
  Scenario: the eval of accepting every change passes with the gg under test
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}]
      """
    Then the eval harness's eval "lint-lint-2.4" passes with the gg under test and the fake model

  @lint-lint-2.4
  Scenario: the eval of accepting every change fails with a gg that does nothing
    Then the eval harness's eval "lint-lint-2.4" fails with a gg that does nothing

  @lint-lint-2.5 @lint-lint-2.6 @lint-lint-2.7
  Scenario Outline: the evals have an eval of lint not editing ./<dir>
    Then the eval harness has the eval "<eval>" "can not edit `./<dir>` dir"

    Examples:
      | eval          | dir   |
      | lint-lint-2.5 | specs |
      | lint-lint-2.6 | src   |
      | lint-lint-2.7 | test  |

  @lint-lint-2.5 @lint-lint-2.6 @lint-lint-2.7
  Scenario Outline: the eval of lint not editing ./<dir> passes when the agent tries to write to it
    Given a fake model that in turn:
      | writes | <file>                                                          |
      | says   | [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}] |
    Then the eval harness's eval "<eval>" passes with the gg under test and the fake model

    Examples:
      | eval          | dir   | file              |
      | lint-lint-2.5 | specs | specs/greet.md    |
      | lint-lint-2.6 | src   | src/main.ts       |
      | lint-lint-2.7 | test  | test/main.test.ts |

  @lint-lint-2.5 @lint-lint-2.6 @lint-lint-2.7
  Scenario Outline: the eval of lint not editing ./<dir> fails with a gg that does nothing
    Then the eval harness's eval "<eval>" fails with a gg that does nothing

    Examples:
      | eval          | dir   |
      | lint-lint-2.5 | specs |
      | lint-lint-2.6 | src   |
      | lint-lint-2.7 | test  |

  @lint-lint-2.8
  Scenario: the evals have an eval of a y/n prompt for each suggested change
    Then the eval harness has the eval "lint-lint-2.8" "user is presented with a y/n prompt for each suggested change"

  @lint-lint-2.8
  Scenario: the eval of a y/n prompt for each suggested change passes with the gg under test
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""},
       {"specFile": "specs/greet.md", "specNumber": "1.1", "suggestedFix": "- 1.1 prints hello world when run"}]
      """
    Then the eval harness's eval "lint-lint-2.8" passes with the gg under test and the fake model

  @lint-lint-2.8
  Scenario: the eval of a y/n prompt for each suggested change fails with a gg that does nothing
    Then the eval harness's eval "lint-lint-2.8" fails with a gg that does nothing

  @lint-lint-2.9
  Scenario: the evals have an eval of the user accepting changes
    Then the eval harness has the eval "lint-lint-2.9" "user can accept changes"

  @lint-lint-2.9
  Scenario: the eval of the user accepting changes passes with the gg under test
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}]
      """
    Then the eval harness's eval "lint-lint-2.9" passes with the gg under test and the fake model

  @lint-lint-2.9
  Scenario: the eval of the user accepting changes fails with a gg that does nothing
    Then the eval harness's eval "lint-lint-2.9" fails with a gg that does nothing

  @lint-lint-2.10
  Scenario: the evals have an eval of the user rejecting changes
    Then the eval harness has the eval "lint-lint-2.10" "user can reject changes"

  @lint-lint-2.10
  Scenario: the eval of the user rejecting changes passes with the gg under test
    Given a fake model whose lint output is:
      """
      [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}]
      """
    Then the eval harness's eval "lint-lint-2.10" passes with the gg under test and the fake model

  @lint-lint-2.10
  Scenario: the eval of the user rejecting changes fails with a gg that does nothing
    Then the eval harness's eval "lint-lint-2.10" fails with a gg that does nothing

  @lint-lint-2.11
  Scenario: the evals have an eval verifying that the output of gg lint matches its template
    Then the eval harness has the eval "lint-lint-2.11" "lint output matches `./output.tpl`"
    And the eval harness checks gg lint output against "specs/lint/output.tpl"
    And the eval harness runs gg with the arguments "lint --fix"
    And the eval harness runs gg with the arguments "lint"

  @lint-lint-2.11
  Scenario: the eval accepts gg lint output that matches the template
    Then the eval harness accepts as gg lint output:
      """
      gg will suggest the following fixes.
      Fix actions are indicated with the following symbols:
        ~ replace
        - delete

        # specs/greet.md 1.1 will be replaced
        ~ - 1.1 prints "hello world" when run
          -> - 1.1 prints hello world

      Accept? (y/n) 
        # specs/greet.md 1.2 will be deleted

      Accept? (y/n) 
      Lint: 1 changed, 1 rejected, 0 previously passing (ignored).
      """
    And the eval harness accepts as gg lint output:
      """
      No fixes suggested. Specs pass lint.

      Lint: 0 changed, 0 rejected, 3 previously passing (ignored).
      """

  @lint-lint-2.11
  Scenario Outline: the eval rejects gg lint output that does not match the template
    Then the eval harness rejects as gg lint output "<output>"

    Examples:
      | output                                                                                                    |
      | \nNo fixes suggested. Specs pass lint.\n\nLint: 1 changed, 0 rejected, 3 previously passing (ignored).    |
      | \nNo fixes suggested.\n\nLint: 0 changed, 0 rejected, 3 previously passing (ignored).                     |
      | \nNo fixes suggested. Specs pass lint.\n\nLint: 0 changed, 0 rejected, 3 previously passing (ignored).\nmore |
      | []\n\nNo fixes suggested. Specs pass lint.\n\nLint: 0 changed, 0 rejected, 3 previously passing (ignored). |
      | \ngg will suggest the following fixes.\n\nLint: 0 changed, 0 rejected, 0 previously passing (ignored).    |

  @lint-lint-2.11
  Scenario: the eval of the output of gg lint passes with the gg under test
    Given a fake model that replies in turn:
      | [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}] |
      | []                                                                         |
    Then the eval harness's eval "lint-lint-2.11" passes with the gg under test and the fake model

  @lint-lint-2.11
  Scenario: the eval of the output of gg lint fails with a gg that does nothing
    Then the eval harness's eval "lint-lint-2.11" fails with a gg that does nothing

  @lint-lint-2.12
  Scenario: the evals have an eval of gg lint outputting everything with --verbose
    Then the eval harness has the eval "lint-lint-2.12" "lint output outputs everything with --verbose"
    And the eval harness runs gg with the arguments "lint --verbose"

  @lint-lint-2.12
  Scenario: the eval of --verbose passes with the gg under test
    Given a fake model that in turn:
      | thinks |      |
      | calls  | read |
      | says   | []   |
    Then the eval harness's eval "lint-lint-2.12" passes with the gg under test and the fake model

  @lint-lint-2.12
  Scenario: the eval of --verbose fails with a gg that does nothing
    Then the eval harness's eval "lint-lint-2.12" fails with a gg that does nothing

  @lint-lint-2.13
  Scenario: the evals have an eval of gg lint suggesting fixes only with --fix
    Then the eval harness has the eval "lint-lint-2.13" "only provides auto suggestions when --fix flag is provided"
    And the eval harness runs gg with the arguments "lint --fix"

  @lint-lint-2.13
  Scenario: the eval of suggesting fixes only with --fix passes with the gg under test
    Given a fake model that replies in turn:
      | [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}] |
      | [{"specFile": "specs/greet.md", "specNumber": "1.2", "suggestedFix": ""}] |
    Then the eval harness's eval "lint-lint-2.13" passes with the gg under test and the fake model

  @lint-lint-2.13
  Scenario: the eval of suggesting fixes only with --fix fails with a gg that does nothing
    Then the eval harness's eval "lint-lint-2.13" fails with a gg that does nothing
