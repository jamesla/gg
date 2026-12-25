Feature: gg generate

  @generate-generate-1.2
  Scenario: gg generate runs the generate skill with an agent of the pi sdk, without claude
    Given a fake claude on the PATH
    And a fake model that in turn:
      | says | done |
    When I run "gg generate"
    Then the exit code is 0
    And the model was asked to follow the skill "generate"
    And claude was not run

  @generate-generate-1.2
  Scenario: the agent gg generate runs works in the project with its tools
    Given a fake model that in turn:
      | writes | hello.txt                |
      | runs   | cp hello.txt copy.txt    |
      | says   | The files are generated. |
    When I run "gg generate"
    Then the exit code is 0
    And the file "hello.txt" contains:
      """
      written by the agent
      """
    And the file "copy.txt" contains:
      """
      written by the agent
      """

  @generate-generate-1.2
  Scenario: gg generate fails when its agent fails
    Given a fake model that fails with "the prompt is not valid"
    When I run "gg generate"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "gg: failed to generate"

  @generate-generate-1.1
  Scenario: gg generate refuses to generate while there are added specs, and advises to run lint first
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg generate"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "refusing to generate"
    And stderr mentions "Run `gg lint` first"
    And the model was not asked

  @generate-generate-1.1
  Scenario: gg generate refuses to generate while there are modified specs, and advises to run lint first
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      """
    And a fake model that in turn:
      | says | done |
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
    And the model was not asked

  @generate-generate-1.1
  Scenario: gg generate generates when no spec is added or modified
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg generate"
    Then the exit code is 0
    And stderr is empty
    And the model was asked 1 time

  @generate-generate-3.1
  Scenario: gg generate --force generates even while specs are added or modified
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    And a fake model that in turn:
      | says | done |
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
    And the model was asked 1 time

  @generate-generate-3.2 @generate-generate-3.2.1
  Scenario: gg generate --verbose logs all output
    Given a fake model that in turn:
      | thinks |            |
      | calls  | read       |
      | calls  | read       |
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

  @generate-generate-3.2
  Scenario: gg generate without --verbose logs only what the agent says
    Given a fake model that in turn:
      | thinks |            |
      | calls  | read       |
      | runs   | git status |
      | says   | done       |
    When I run "gg generate"
    Then the exit code is 0
    And stdout is "⏺ done"
    And stderr is empty

  @generate-generate-1.4
  Scenario: gg generate outputs each thing the agent says as a point, then the summary
    Given a fake model that in turn:
      | says   | specs/gg/lint.md 1.7 is new and has no scenario yet, so I'll add one before touching src.            |
      | writes | scenario.feature                                                                                     |
      | says   | The bdd for 1.7 fails as expected: the item still shows as added after a clean lint run.             |
      | runs   | echo run the bdds                                                                                    |
      | says   | All 42 scenarios pass.                                                                               |
      | calls  | read                                                                                                 |
      | says   | Generate: success. 4 specs generated, 5 files changed, 42 scenarios passed, 0 failed, 3 iterations. |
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

  @generate-generate-1.4
  Scenario: gg generate outputs each line of a message of several paragraphs as its own progress line
    Given a fake model that says:
      """
      The build passed.

      7 of 7 scenarios passed,
      with 100% coverage.

      Generate: success. 1 specs generated, 2 files changed, 7 scenarios passed, 0 failed, 1 iterations.
      """
    When I run "gg generate"
    Then the exit code is 0
    And stderr is empty
    And stdout is:
      """
      ⏺ The build passed.
      ⏺ 7 of 7 scenarios passed,
      ⏺ with 100% coverage.

      Generate: success. 1 specs generated, 2 files changed, 7 scenarios passed, 0 failed, 1 iterations.
      """

  @generate-generate-1.4
  Scenario: gg generate outputs each progress line as the agent says it
    Given a fake model that says "The specs are read." then waits before saying "Generate: success."
    When I start "gg generate"
    Then stdout shows "⏺ The specs are read." while the model is still waiting
    When the model is allowed to finish
    Then the exit code is 0
    And stdout mentions "Generate: success."

  @generate-generate-1.4
  Scenario: the generate skill ends with the summary gg generate outputs
    Then the skill "generate" mentions "Generate: <success|failure>. <n> specs generated, <n> files changed, <n> scenarios passed, <n> failed, <n> iterations."

  @generate-generate-1.2.1 @generate-generate-1.2.2
  Scenario: the generate skill generates bdds, then src, from the specs
    Then the project has a skill called "generate"
    And the skill "generate" has the step "Read the specs" before the step "Generate bdds"
    And the skill "generate" has the step "Generate bdds" before the step "Generate src"

  @generate-generate-1.2.3
  Scenario: the generate skill runs the bdds against src and loops after generating src
    Then the skill "generate" has the step "Generate src" before the step "Run and loop"
    And the skill "generate" mentions "Repeat until every scenario passes."

  @generate-generate-1.2.4
  Scenario: the generate skill runs make build once the bdds pass
    Then the skill "generate" has the step "Run and loop" before the step "Build"
    And the skill "generate" mentions "build command: `make build`"

  @generate-generate-1.2.5
  Scenario: the generate skill runs make evals once the build succeeds and loops until they pass
    Then the skill "generate" has the step "Build" before the step "Evals"
    And the skill "generate" has the step "Evals" before the step "Report"
    And the skill "generate" mentions "evals command: `make evals`"
    And the skill "generate" mentions "Repeat until `make evals` passes."

  @generate-generate-1.3
  Scenario Outline: the agent gg generate runs may not write to specs
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      """
    And a fake model that in turn:
      | <action> | <file> |
      | says     | done   |
    When I run "gg generate --force"
    Then the exit code is 0
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
      """
    And the file "specs/new.md" does not exist
    And the model was told "specs/ is protected"

    Examples:
      | action | file                  |
      | writes | specs/a.md            |
      | writes | specs/new.md          |
      | writes | ./specs/new.md        |
      | writes | src/../specs/new.md   |
      | edits  | specs/a.md            |
      | edits  | src/../specs/a.md     |

  @generate-generate-1.3
  Scenario: the agent gg generate runs may not write to specs by its absolute path
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      """
    And a fake model that in turn:
      | writes | <project>/specs/a.md |
      | says   | done                 |
    When I run "gg generate --force"
    Then the exit code is 0
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
      """
    And the model was told "specs/ is protected"

  @generate-generate-1.3
  Scenario: the agent gg generate runs may still write everywhere else
    Given a fake model that in turn:
      | writes | specsheet.md       |
      | writes | src/specs/a.md     |
      | says   | done               |
    When I run "gg generate --force"
    Then the exit code is 0
    And the file "specsheet.md" contains:
      """
      written by the agent
      """
    And the file "src/specs/a.md" contains:
      """
      written by the agent
      """

  @generate-generate-2.1
  Scenario: the evals have an eval verifying that the output of gg generate matches its template
    Then the eval harness has the eval "generate-generate-2.1" "verifies that generate output matches ./output.tpl"
    And the eval harness checks gg generate output against "specs/generate/output.tpl"
    And the eval harness runs gg with the arguments "generate"

  @generate-generate-2.1
  Scenario: the eval accepts gg generate output that matches the template
    Then the eval harness accepts as gg generate output:
      """
      ⏺ specs/my-new-feature.md 1.1 is new, so I'll add its scenario and then the src.
      ⏺ The scenario passes, so the generated src matches the specs.

      Generate: success. 2 specs generated, 6 files changed, 5 scenarios passed, 0 failed, 1 iterations.
      """

  @generate-generate-2.1
  Scenario Outline: the eval rejects gg generate output that does not match the template
    Then the eval harness rejects as gg generate output "<output>"

    Examples:
      | output                                                                                                         |
      | ⏺ done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.    |
      | ⏺ done\nsome other line\n\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
      | ⏺ done\n\nGenerate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 1 iterations.  |
      | ⏺ done\n\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.\n⏺ more |
      | ⏺ done\n\nGenerate: success. n specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.  |
