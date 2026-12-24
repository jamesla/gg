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
  Scenario: gg lint runs the claude lint skill non-interactively
    Given a fake claude that records its arguments
    When I run "gg lint"
    Then the exit code is 0
    And claude was run non-interactively with "/lint"

  @gg-lint-1.1
  Scenario: gg lint reads the fixes in the skill's json output
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg lint" and press "n"
    Then the exit code is 0
    And stdout mentions "specs/a.md"
    And stdout mentions "- 1.1 one thing"
    And stdout mentions "- 1.1 one "

  @gg-lint-1.1
  Scenario: gg lint passes without asking anything when the skill's output is an empty array
    Given a fake claude whose lint output is:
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
    Given a fake claude whose lint output is:
      """
      FAIL: specs/a.md 1.1 can be simplified
      """
    When I run "gg lint" and press "y"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "invalid lint output"

  @gg-lint-1.2
  Scenario: gg lint prompts the user to accept or reject each suggested change
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg lint" and press "yn"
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
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg lint" and press "xn y"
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
  Scenario: gg applies accepted changes itself, without running claude again
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "gg lint" and press "yy"
    Then the exit code is 0
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one
      - 1.2 other
      """
    And claude was run 1 time

  @gg-lint-1.3
  Scenario: gg lint fails when an accepted change does not apply
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.4", "suggestedFix": "- 1.4 gone"}]
      """
    When I run "gg lint" and press "y"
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
    Given a fake claude whose lint output is:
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
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg state add specs/a.md 1.3"
    And I run "gg lint" and press "yn"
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
    And a fake claude whose lint output is:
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
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg lint" and press "y"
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
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg state add specs/a.md 1.1"
    And I remember the lockfile
    And I run "gg lint" and press "y"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
    And the specHash of "specs/a.md" item "1.1" has changed

  @gg-lint-1.6
  Scenario: gg lint removes an item from the lockfile when its change is rejected
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg lint" and press "n"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |

  @gg-lint-1.6
  Scenario: gg lint removes an item from the lockfile when the item is deleted
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I run "gg lint" and press "y"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |

  @gg-lint-1.6
  Scenario: gg lint removes an item from the lockfile when its deletion is rejected
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": ""}]
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I run "gg lint" and press "n"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |

  @gg-lint-1.6
  Scenario: gg lint rejects a change to an item the lockfile does not hold without failing
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/a.md 1.3"
    And I remember the lockfile
    And I run "gg lint" and press "n"
    Then the exit code is 0
    And stderr is empty
    And the lockfile is as I remembered it

  @gg-lint-1.7
  Scenario: gg lint adds every added item without a suggested change to the lockfile
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]
      """
    When I run "gg lint" and press "n"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |

  @gg-lint-1.7
  Scenario: gg lint adds every modified item without a suggested change to the lockfile, as it is now
    Given a fake claude whose lint output is:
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
    And I run "gg lint" and press "y"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
      | specs/a.md | 1.3 |
    And the specHash of "specs/a.md" item "1.2" has changed
    And the specHash of "specs/a.md" item "1.3" has not changed

  @gg-lint-1.7
  Scenario: gg lint adds every drifted item to the lockfile when no change is suggested
    Given a fake claude whose lint output is:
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

  @gg-lint-2.1
  Scenario: gg lint shows each suggested fix, asks to accept it, and ends with a summary
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 reads it's json output
      - 1.2 other
      - 2.3 shows one suggested change at a time
      """
    And a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 reads its json output"},
       {"specFile": "specs/a.md", "specNumber": "2.3", "suggestedFix": ""}]
      """
    When I run "gg lint" and press "yn"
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
    Given a fake claude whose lint output is:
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
    Given a fake claude whose lint output is:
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
    Given a fake claude whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I start "gg lint"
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
    Given a fake claude that warns "careful" on stderr, whose lint output is:
      """
      [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
       {"specFile": "specs/a.md", "specNumber": "1.3", "suggestedFix": "- 1.3 two"}]
      """
    When I run "gg lint" and press "yn"
    Then the exit code is 0
    And stderr is empty

  @gg-lint-2.2
  Scenario: gg lint says why on stderr when lint fails
    Given a fake claude that says "boom" and exits with 3
    When I run "gg lint"
    Then the exit code is 3
    And stdout is empty
    And stderr mentions "boom"

  @gg-lint-2.1 @gg-lint-2.2
  Scenario: gg lint shows no progress while claude runs
    Given a fake claude that in turn:
      | thinks |            |
      | calls  | Read       |
      | calls  | Grep       |
      | runs   | git status |
      | calls  | Agent      |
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

  @gg-lint-3.2 @gg-lint-3.2.1
  Scenario: gg lint --fix runs the fixing workflow
    Given a fake claude whose lint output is:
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
    Given a fake claude whose lint output is:
      """
      []
      """
    When I run "gg lint --nope"
    Then the exit code is 2
    And claude was not run

  @gg-lint-3.3 @gg-lint-3.3.1
  Scenario: gg lint --verbose logs all output
    Given a fake claude that in turn:
      | thinks |            |
      | calls  | Read       |
      | calls  | Grep       |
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
  Scenario: gg lint --verbose logs what claude writes to stderr
    Given a fake claude that warns "careful" on stderr, whose lint output is:
      """
      []
      """
    When I run "gg lint --verbose"
    Then the exit code is 0
    And stderr mentions "careful"
