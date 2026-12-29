Feature: gg state

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.4 last
      """

  @cli-state-state-1.1
  Scenario: gg state runs without an llm
    Given a fake claude on the PATH
    And a fake model that in turn:
      | says | done |
    When I run "gg state add specs/a.md 1.1"
    Then the exit code is 0
    When I run "gg state ls"
    Then the exit code is 0
    When I run "gg state rm specs/a.md 1.1"
    Then the exit code is 0
    And claude was not run
    And the model was not asked

  @cli-state-state-1.1
  Scenario: gg state groups the commands that manage the state of the specs
    When I run "gg state"
    Then the exit code is 2
    And stdout is empty
    And stderr mentions "add"
    And stderr mentions "ls"
    And stderr mentions "rm"

  @cli-state-state-1.2
  Scenario: gg state keeps the lockfile ./specs.lock
    When I run "gg state add specs/a.md 1.1"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |

  @cli-state-state-1.3
  Scenario: the lockfile matches the schema of the template ./schema.json.tpl
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    Then the exit code is 0
    And the lockfile matches the schema "specs/cli/state/schema.json.tpl"

  @cli-state-state-1.3
  Scenario: the lockfile still matches the schema when it holds no spec
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state rm specs/a.md 1.1"
    Then the exit code is 0
    And the lockfile matches the schema "specs/cli/state/schema.json.tpl"
    And the file "specs.lock" contains:
      """
      {
        "specs": []
      }
      """

  @cli-state-state-1.4
  Scenario: an item is identified by its spec file, the headings and parent items it sits under, and its number
    Given a file "specs/b.md" containing:
      """
      # b
      ## 1. requirements
      # stack
      - 1.1 typescript
        - 1.1.1 strict
      # coding
      - 1.1 tests
        - 1.1.1 strict
      """
    When I run "gg state add specs/b.md 1.1.1 --path stack>1.1 --applied"
    Then the exit code is 0
    And the lockfile locks the items under their paths:
      | specs/b.md | stack > 1.1 | 1.1.1 |
    When I run "gg state ls --all"
    Then stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1    added
      specs/a.md:1.2    added
      specs/a.md:1.4    added
      specs/b.md:1      added
      specs/b.md:1.1    added
      specs/b.md:1.1    added
      specs/b.md:1.1.1  added

      specs/b.md:1.1.1  applied

      0 modified, 7 added, 0 planned, 0 removed, 1 applied
      """

  @cli-state-state-1.4
  Scenario: an item edited under one heading leaves the item of the same number under another unchanged
    Given a file "specs/b.md" containing:
      """
      # stack
      - 1.1 typescript
      # coding
      - 1.1 tests
      """
    When I run "gg state add specs/b.md 1.1 --path stack --applied"
    And I run "gg state add specs/b.md 1.1 --path coding --applied"
    And the file "specs/b.md" is changed to:
      """
      # stack
      - 1.1 typescript
      # coding
      - 1.1 unit tests
      """
    And I run "gg state ls"
    Then stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  added
      specs/a.md:1.2  added
      specs/a.md:1.4  added
      specs/b.md:1.1  modified

      1 modified, 3 added, 0 planned, 0 removed, 1 applied
      """

  @cli-state-state-1.5
  Scenario: gg state add changes only the one item identified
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
    And the lockfile locks the items under their paths:
      | specs/b.md | coding | 1.1 |

  @cli-state-state-1.5
  Scenario: gg state rm changes only the one item identified
    Given a file "specs/b.md" containing:
      """
      # stack
      - 1.1 typescript
      # coding
      - 1.1 tests
      """
    When I run "gg state add specs/b.md 1.1 --path stack"
    And I run "gg state add specs/b.md 1.1 --path coding"
    And I run "gg state rm specs/b.md 1.1 --path coding"
    Then the exit code is 0
    And stdout is empty
    And the lockfile locks the items under their paths:
      | specs/b.md | stack | 1.1 |

  @cli-state-state-1.5
  Scenario Outline: gg state <command> refuses an item whose number its file repeats, unless its path says which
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
    And I run "gg state <command> specs/b.md 1.1"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/b.md 1.1 is ambiguous: give its path with --path"
    And the lockfile is as I remembered it

    Examples:
      | command |
      | add     |
      | rm      |

  @cli-state-state-1.6
  Scenario: each item is in one state: added, modified, planned, applied or removed
    Given a file "specs/b.md" containing:
      """
      # b
      - 1.1 one
      - 1.2 two
      - 1.3 three
      - 1.4 four
      """
    When I run "gg state add specs/b.md 1.2"
    And I run "gg state add specs/b.md 1.3"
    And I run "gg state add specs/b.md 1.4 --applied"
    And I run "gg state add specs/a.md 1.4 --applied"
    And the file "specs/b.md" is changed to:
      """
      # b
      - 1.1 one
      - 1.2 two
      - 1.3 three, changed
      """
    And I run "gg state ls --all"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  added
      specs/a.md:1.2  added
      specs/b.md:1.1  added
      specs/b.md:1.2  planned
      specs/b.md:1.3  modified
      specs/b.md:1.4  removed

      specs/a.md:1.4  applied

      1 modified, 3 added, 1 planned, 1 removed, 1 applied
      """

  @cli-state-state-1.6
  Scenario: an item whose spec file is deleted is removed until its code is removed
    When I run "gg state add specs/a.md 1.1 --applied"
    And the file "specs/a.md" is deleted
    And I run "gg state ls"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  removed

      0 modified, 0 added, 0 planned, 1 removed, 0 applied
      """

  @cli-state-state-1.7
  Scenario: an applied item that is edited becomes modified
    When I run "gg state add specs/a.md 1.1 --applied"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing, edited
      - 1.2 other
      - 1.4 last
      """
    And I run "gg state ls"
    Then the exit code is 0
    And stdout mentions "specs/a.md:1.1  modified"
    And stdout mentions "1 modified, 2 added, 0 planned, 0 removed, 0 applied"

  @cli-state-state-1.7
  Scenario: an edited applied item becomes planned once it passes plan again
    When I run "gg state add specs/a.md 1.1 --applied"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing, edited
      - 1.2 other
      - 1.4 last
      """
    And I run "gg state add specs/a.md 1.1"
    And I run "gg state ls"
    Then the exit code is 0
    And stdout mentions "specs/a.md:1.1  planned"
    And stdout mentions "0 modified, 2 added, 1 planned, 0 removed, 0 applied"
