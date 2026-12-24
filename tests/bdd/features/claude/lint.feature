Feature: claude lint skill

  @claude-lint-1.1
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

  @claude-lint-1.1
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

  @claude-lint-1.1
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

  @claude-lint-1.2 @claude-lint-1.3
  Scenario: the lint skill checks each linted spec against the existing specs, across files
    Then the claude skill "lint" mentions "Read every `specs/**/*.md` in full"
    And the claude skill "lint" mentions "compare each item to lint against every existing item, locked or not, within a file and across files"

  @claude-lint-1.2 @claude-lint-1.3 @claude-lint-1.4
  Scenario Outline: the lint skill checks for <check>
    Then the claude skill "lint" mentions "<mention>"

    Examples:
      | check                           | mention             |
      | contradictions                  | **Contradiction.**  |
      | overlaps                        | **Overlap.**        |
      | wording that can be simplified  | **Simplification.** |

  # the specs number two items 1.6: this one is the first, "checks each spec 5 times"
  @claude-lint-1.6
  Scenario: the lint skill checks each spec 5 times
    Then the claude skill "lint" mentions "Run the checks 5 times"
    And the claude skill "lint" mentions "Every item to lint is checked in each of the 5 runs"

  # the second item numbered 1.6
  @claude-lint-1.6
  Scenario: the lint skill reports an item when at least 3 runs flag it
    Then the claude skill "lint" mentions "Keep an item only when at least 3 of the 5 runs flag it"

  @claude-lint-1.8
  Scenario: the lint skill suggests a fix only when the fix passes the checks in at least 4 runs
    Then the claude skill "lint" mentions "Check each fix 5 times"
    And the claude skill "lint" mentions "Suggest a fix only when at least 4 of its 5 runs pass"

  @claude-lint-1.9
  Scenario: the lint skill retries where necessary
    Then the claude skill "lint" mentions "Retry where necessary"
    And the claude skill "lint" mentions "A run that fails or returns nothing usable is run again"
    And the claude skill "lint" mentions "Otherwise redraft it and check it again"
    And the claude skill "lint" mentions "Output the Stop hook rejects is corrected and returned again"

  @claude-lint-1.7 @claude-lint-2.1
  Scenario: the lint skill's hook allows an empty array, which is a pass
    Then the project has a claude skill called "lint"
    When the claude skill "lint" outputs:
      """
      []
      """
    Then the hook allows it

  @claude-lint-1.7 @claude-lint-2.1
  Scenario: the lint skill's hook allows fixes that match the schema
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

  @claude-lint-1.7 @claude-lint-2.1
  Scenario Outline: the lint skill's hook rejects output that does not match the schema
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
