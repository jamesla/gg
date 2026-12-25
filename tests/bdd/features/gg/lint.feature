Feature: gg lint

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 two things
      """

  @gg-lint-1.1
  Scenario: gg lint runs the lint skill non-interactively, with an agent of the pi sdk
    Given a fake claude on the PATH
    And a fake model whose lint output is:
      """
      []
      """
    When I run "gg lint"
    Then the exit code is 0
    And the model was asked to follow the claude skill "lint" with its file "schema.json"
    And claude was not run

  @gg-lint-1.1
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

  @gg-lint-1.1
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

  @gg-lint-1.1
  Scenario: gg lint fails when the skill's output is not json
    Given a fake model whose lint output is:
      """
      FAIL: specs/a.md 1.1 can be simplified
      """
    When I run "gg lint --fix" and press "y"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "invalid lint output"

  @gg-lint-1.2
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

  @gg-lint-1.2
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

  @gg-lint-1.3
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

  @gg-lint-1.3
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

  @gg-lint-1.4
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

  @gg-lint-1.4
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

  @gg-lint-1.4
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

  @gg-lint-1.5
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
    When I run "gg state show --all"
    Then the exit code is 0
    And stdout is:
      """
      SPEC FILE   NUMBER  STATE

      specs/a.md  1.1     unchanged
      specs/a.md  1.2     unchanged
      specs/a.md  1.3     unchanged

      0 modified, 0 added, 3 unchanged
      """

  @gg-lint-1.5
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

  @gg-lint-1.6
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

  @gg-lint-1.6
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

  @gg-lint-1.6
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

  @gg-lint-1.6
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

  @gg-lint-1.7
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

  @gg-lint-1.7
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

  @gg-lint-1.7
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
    When I run "gg state show"
    Then the exit code is 0
    And stdout is:
      """
      SPEC FILE   NUMBER  STATE

      0 modified, 0 added, 3 unchanged
      """

  @gg-lint-1.8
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

  @gg-lint-1.8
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

  @gg-lint-2.1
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
        - - 2.3 shows one suggested change at a time

      Accept? (y/n) n

      Lint: 1 changed, 1 rejected, 0 previously passing (ignored).
      """

  @gg-lint-2.1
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

  @gg-lint-2.1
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

  @gg-lint-2.1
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

  @gg-lint-2.2
  Scenario: gg lint writes nothing to stderr when lint does not fail
    Given a fake model that in turn:
      | thinks |                                                                                  |
      | calls  | read                                                                             |
      | runs   | echo careful >&2                                                                 |
      | says   | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}, {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}] |
    When I run "gg lint --fix" and press "yn"
    Then the exit code is 0
    And stderr is empty

  @gg-lint-2.2
  Scenario: gg lint says why on stderr when lint fails
    Given a fake model that fails with "boom"
    When I run "gg lint"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "gg: failed to lint"
    And stderr mentions "boom"

  @gg-lint-2.1 @gg-lint-2.2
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

  @gg-lint-3.1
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

  @gg-lint-3.1
  Scenario: gg lint without a flag passes when it finds nothing
    Given a fake model whose lint output is:
      """
      []
      """
    When I run "gg lint"
    Then the exit code is 0
    And stderr is empty
    And stdout mentions "No fixes suggested. Specs pass lint."

  @gg-lint-3.2 @gg-lint-3.2.1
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

  @gg-lint-3.2
  Scenario: gg lint takes no other flag
    Given a fake model whose lint output is:
      """
      []
      """
    When I run "gg lint --nope"
    Then the exit code is 2
    And the model was not asked

  @gg-lint-3.3 @gg-lint-3.3.1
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

  @gg-lint-3.3 @gg-lint-3.3.1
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

  @gg-lint-4.1
  Scenario: the lint skill lints every spec when there is no lockfile, as gg state show shows them all as added
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    When the claude skill "lint" looks for the specs that have drifted with "gg state show"
    Then the claude skill "lint" lints the specs:
      | specs/a.md | 1.1 | added |
      | specs/a.md | 1.2 | added |

  @gg-lint-4.1
  Scenario: the lint skill lints nothing when every spec is in the lockfile
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And the claude skill "lint" looks for the specs that have drifted with "gg state show"
    Then the claude skill "lint" has no specs to lint

  @gg-lint-4.1
  Scenario: the lint skill only lints the specs gg state show shows as drifted from the lockfile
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
    And the claude skill "lint" looks for the specs that have drifted with "gg state show"
    Then the claude skill "lint" lints the specs:
      | specs/a.md | 1.2 | modified |
      | specs/a.md | 1.3 | modified |
      | specs/b.md | 1.1 | added    |

  @gg-lint-4.2 @gg-lint-4.3
  Scenario: the lint skill checks each linted spec against the existing specs, across files
    Then the claude skill "lint" mentions "Read every `specs/**/*.md` in full"
    And the claude skill "lint" mentions "compare each item to lint against every existing item, locked or not, within a file and across files"

  @gg-lint-4.2 @gg-lint-4.3 @gg-lint-4.4
  Scenario Outline: the lint skill checks for <check>
    Then the claude skill "lint" mentions "<mention>"

    Examples:
      | check                           | mention             |
      | contradictions                  | **Contradiction.**  |
      | overlaps                        | **Overlap.**        |
      | wording that can be simplified  | **Simplification.** |

  @gg-lint-4.5
  Scenario: the lint skill checks each spec 5 times
    Then the claude skill "lint" mentions "Run the checks 5 times"
    And the claude skill "lint" mentions "Every item to lint is checked in each of the 5 runs"

  @gg-lint-4.6
  Scenario: the lint skill reports an item when at least 3 runs flag it
    Then the claude skill "lint" mentions "Keep an item only when at least 3 of the 5 runs flag it"

  @gg-lint-4.8
  Scenario: the lint skill suggests a fix only when the fix passes the checks in at least 4 runs
    Then the claude skill "lint" mentions "Check each fix 5 times"
    And the claude skill "lint" mentions "Suggest a fix only when at least 4 of its 5 runs pass"

  @gg-lint-4.9
  Scenario: the lint skill retries where necessary
    Then the claude skill "lint" mentions "Retry where necessary"
    And the claude skill "lint" mentions "A run that fails or returns nothing usable is run again"
    And the claude skill "lint" mentions "Otherwise redraft it and check it again"
    And the claude skill "lint" mentions "Output the schema hook rejects is corrected and returned again"

  @gg-lint-4.9
  Scenario: gg lint runs the lint skill again when a run errors
    Given a fake model that fails with "overloaded" once, then in turn:
      | says | [] |
    When I run "gg lint"
    Then the exit code is 0
    And stderr is empty
    And stdout mentions "No fixes suggested. Specs pass lint."

  @gg-lint-4.7 @gg-lint-4.9
  Scenario: gg lint has the lint skill answer again when the hook rejects its output
    Given a fake model that replies in turn:
      | PASS |
      | []   |
    When I run "gg lint"
    Then the exit code is 0
    And stderr is empty
    And the model was asked 2 times
    And the model was told "lint output must be only a JSON array matching the lint skill's schema.json"

  @gg-lint-4.7 @gg-lint-4.9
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

  @gg-lint-4.7 @gg-lint-4.10
  Scenario: gg lint's hook allows an empty array, which is a pass
    Given a fake model whose lint output is:
      """
      []
      """
    When I run "gg lint"
    Then the exit code is 0
    And the model was asked 1 time

  @gg-lint-4.7 @gg-lint-4.10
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

  @gg-lint-4.7 @gg-lint-4.10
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

  @gg-lint-4.7 @gg-lint-4.10
  Scenario: the lint skill's Stop hook allows an empty array when claude runs the skill
    Then the project has a claude skill called "lint"
    When the claude skill "lint" outputs:
      """
      []
      """
    Then the hook allows it

  @gg-lint-4.7 @gg-lint-4.10
  Scenario: the lint skill's Stop hook allows fixes that match the schema when claude runs the skill
    When the claude skill "lint" outputs:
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

  @gg-lint-4.7 @gg-lint-4.10
  Scenario Outline: the lint skill's Stop hook rejects output that does not match the schema when claude runs the skill
    When the claude skill "lint" outputs:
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
