Feature: gg generate

  @gg-generate-1.1
  Scenario: gg generate runs the claude generate skill non-interactively
    Given a fake claude that records its arguments
    When I run "gg generate"
    Then the exit code is 0
    And claude was run non-interactively with "/generate"

  @gg-generate-1.2
  Scenario: gg generate refuses to generate while there are added specs, and advises to run lint first
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    And a fake claude whose lint output is:
      """
      []
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg generate"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "refusing to generate"
    And stderr mentions "Run `gg lint` first"
    And claude was not run

  @gg-generate-1.2
  Scenario: gg generate refuses to generate while there are modified specs, and advises to run lint first
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      """
    And a fake claude whose lint output is:
      """
      []
      """
    When I run "gg state add specs/a.md 1.1"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 another thing
      """
    And I run "gg generate"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "refusing to generate"
    And stderr mentions "Run `gg lint` first"
    And claude was not run

  @gg-generate-1.2
  Scenario: gg generate generates when no spec is added or modified
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    And a fake claude whose lint output is:
      """
      []
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg generate"
    Then the exit code is 0
    And stderr is empty
    And claude was run 1 time

  @gg-generate-2.1
  Scenario: gg generate --force generates even while specs are added or modified
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    And a fake claude whose lint output is:
      """
      []
      """
    When I run "gg state add specs/a.md 1.1"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 another thing
      - 1.2 other
      """
    And I run "gg generate --force"
    Then the exit code is 0
    And stderr is empty
    And claude was run 1 time

  @gg-generate-2.2 @gg-generate-2.2.1
  Scenario: gg generate --verbose logs all output
    Given a fake claude that in turn:
      | thinks |            |
      | calls  | Read       |
      | calls  | Read       |
      | runs   | git status |
      | says   | done       |
    When I run "gg generate --verbose"
    Then the exit code is 0
    And stdout is "⏺ done"
    And the running log on stderr is:
      """
      thinking ...
      reading 2 files ...
      bash(git status) ...
      """

  @gg-generate-2.2
  Scenario: gg generate without --verbose logs only what claude says
    Given a fake claude that in turn:
      | thinks |            |
      | calls  | Read       |
      | runs   | git status |
      | says   | done       |
    When I run "gg generate"
    Then the exit code is 0
    And stdout is "⏺ done"
    And stderr is empty

  @gg-generate-3.1
  Scenario: gg generate outputs each thing claude says as a point, then the summary
    Given a fake claude that in turn:
      | says  | specs/gg/lint.md 1.7 is new and has no scenario yet, so I'll add one before touching src.            |
      | calls | Write                                                                                                |
      | says  | The bdd for 1.7 fails as expected: the item still shows as added after a clean lint run.             |
      | runs  | nix develop -c cargo test                                                                            |
      | says  | All 42 scenarios pass.                                                                               |
      | calls | Read                                                                                                 |
      | says  | Generate: success. 4 specs generated, 5 files changed, 42 scenarios passed, 0 failed, 3 iterations. |
    When I run "gg generate"
    Then the exit code is 0
    And stderr is empty
    And stdout is:
      """
      ⏺ specs/gg/lint.md 1.7 is new and has no scenario yet, so I'll add one before touching src.
      ⏺ The bdd for 1.7 fails as expected: the item still shows as added after a clean lint run.
      ⏺ All 42 scenarios pass.

      Generate: success. 4 specs generated, 5 files changed, 42 scenarios passed, 0 failed, 3 iterations.
      """

  @gg-generate-3.1
  Scenario: the generate skill ends with the summary gg generate outputs
    Then the claude skill "generate" mentions "Generate: <success|failure>. <n> specs generated, <n> files changed, <n> scenarios passed, <n> failed, <n> iterations."
