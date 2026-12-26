Feature: gg apply

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    And a file "tests/bdd/features/a.feature" containing:
      """
      Feature: a
      """

  @apply-apply-1.1
  Scenario: gg apply is a command of gg
    When I run "gg"
    Then the exit code is 2
    And stderr mentions "apply"

  @apply-apply-1.1
  Scenario: gg apply runs gg plan --fix first when gg state ls lists added specs, asking to accept each suggested fix
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}] |
      | done                                                                           |
    When I run "gg apply" and press "y"
    Then the exit code is 0
    And I was prompted with "Accept? (y/n)" 1 times
    And the model was asked to follow the skill "plan" with its file "schema.json"
    And the model was asked, in its request 2, to follow the skill "generate"
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one
      - 1.2 other
      """
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |

  @apply-apply-1.1
  Scenario: gg apply runs gg plan --fix first when gg state ls lists modified specs
    Given a fake model that replies in turn:
      | []   |
      | done |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 another
      """
    And I run "gg apply"
    Then the exit code is 0
    And stderr is empty
    And the model was asked 2 times
    And stdout mentions "Lint: 0 changed, 0 rejected, 1 previously passing (ignored)."
    And the model was asked, in its request 2, to follow the skill "generate"

  @apply-apply-1.1
  Scenario: gg apply does not plan when gg state ls lists no added or modified specs
    Given a fake model that in turn:
      | says | done |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And stderr is empty
    And stdout is "⏺ done"
    And the model was asked 1 time
    And the model was asked to follow the skill "generate"

  @apply-apply-1.1 @apply-apply-1.4
  Scenario: gg apply shows the output of gg plan --fix, then that of generating
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]                      |
      | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply" and press "y"
    Then the exit code is 0
    And stderr is empty
    And the terminal, with the keys I pressed, shows:
      """

      gg will suggest the following fixes.
      Fix actions are indicated with the following symbols:
        ~ replace
        - delete

        # specs/a.md 1.1 will be replaced
        ~ - 1.1 one thing
          -> - 1.1 one

      Accept? (y/n) y

      Lint: 1 changed, 0 rejected, 0 previously passing (ignored).

      Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.
      """

  @apply-apply-1.1
  Scenario: gg apply does not generate when plan fails
    Given a fake model that fails with "boom"
    When I run "gg apply"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "gg: failed to plan"
    And stderr does not mention "generate"
    And the model was never asked to follow the skill "generate"

  @apply-apply-1.1 @apply-apply-1.5
  Scenario: gg apply plans, which generates the missing bdds, then generates
    Given a file "specs/b.md" containing:
      """
      # b
      - 1.1 prints b
      """
    And a fake model that in turn:
      | says   | []                           |
      | ends   |                              |
      | writes | tests/bdd/features/b.feature |
      | says   | I wrote the bdd.             |
      | ends   |                              |
      | says   | done                         |
    When I run "gg apply"
    Then the exit code is 0
    And stderr is empty
    And the model was asked, in its request 2, to follow the skill "bdd" for the specs:
      | specs/b.md | tests/bdd/features/b.feature |
    And the model was asked, in its request 4, to follow the skill "generate"
    And stdout mentions "⏺ done"

  @apply-apply-1.2
  Scenario: gg apply runs the generate skill with an agent of the pi sdk, without claude
    Given a fake claude on the PATH
    And a fake model that in turn:
      | says | done |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And the model was asked to follow the skill "generate"
    And claude was not run

  @apply-apply-1.2
  Scenario: the agent of the generate skill works in the project with its tools
    Given a fake model that in turn:
      | writes | hello.txt                |
      | runs   | cp hello.txt copy.txt    |
      | says   | The files are generated. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And the file "hello.txt" contains:
      """
      written by the agent
      """
    And the file "copy.txt" contains:
      """
      written by the agent
      """

  @apply-apply-1.2
  Scenario: gg apply fails when the agent of the generate skill fails
    Given a fake model that fails with "the prompt is not valid"
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "gg: failed to generate"

  @apply-apply-1.2 @apply-apply-1.2.1
  Scenario: the generate skill generates src from the specs and their bdds
    Then the project has a skill called "generate"
    And the skill "generate" has the step "Read the specs" before the step "Check the bdds"
    And the skill "generate" has the step "Check the bdds" before the step "Generate src"
    And the skill "generate" mentions "Produce the project the specs describe"

  @apply-apply-1.2.2
  Scenario: the generate skill runs the evals, bdds and unit tests and rebuilds until they pass
    Then the skill "generate" has the step "Generate src" before the step "Test and loop"
    And the skill "generate" mentions "Run the evals, bdds and unit tests. On failure, read the output, fix src, rebuild if necessary, and rerun."
    And the skill "generate" mentions "Repeat until every test passes."
    And the skill "generate" mentions "test command: `make test`, which runs the evals, bdds and unit tests"

  @apply-apply-1.2.3
  Scenario: the generate skill builds the app once the tests pass
    Then the skill "generate" has the step "Test and loop" before the step "Build"
    And the skill "generate" has the step "Build" before the step "Report"
    And the skill "generate" mentions "Once every test passes, build the app."
    And the skill "generate" mentions "build command: `make build`"

  @apply-apply-1.3
  Scenario Outline: the agent of the generate skill may not write to specs
    Given a fake model that in turn:
      | <action> | <file> |
      | says     | done   |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
      - 1.2 other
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

  @apply-apply-1.3
  Scenario: the agent of the generate skill may not write to specs by its absolute path
    Given a fake model that in turn:
      | writes | <project>/specs/a.md |
      | says   | done                 |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    And the model was told "specs/ is protected"

  @apply-apply-1.3
  Scenario: the agent of the generate skill may still write everywhere else
    Given a fake model that in turn:
      | writes | specsheet.md   |
      | writes | src/specs/a.md |
      | says   | done           |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And the file "specsheet.md" contains:
      """
      written by the agent
      """
    And the file "src/specs/a.md" contains:
      """
      written by the agent
      """

  @apply-apply-1.4
  Scenario: gg apply outputs each thing the agent says as it generates as a point, then the summary
    Given a fake model that in turn:
      | says   | specs/gg/lint.md 1.7 is new and has no scenario yet, so I'll add one before touching src.            |
      | writes | scenario.feature                                                                                     |
      | says   | The bdd for 1.7 fails as expected: the item still shows as added after a clean lint run.             |
      | runs   | echo run the bdds                                                                                    |
      | says   | All 42 scenarios pass.                                                                               |
      | calls  | read                                                                                                 |
      | says   | Generate: success. 4 specs generated, 5 files changed, 42 scenarios passed, 0 failed, 3 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And stderr is empty
    And stdout is:
      """
      ⏺ specs/gg/lint.md 1.7 is new and has no scenario yet, so I'll add one before touching src.
      ⏺ The bdd for 1.7 fails as expected: the item still shows as added after a clean lint run.
      ⏺ All 42 scenarios pass.

      Generate: success. 4 specs generated, 5 files changed, 42 scenarios passed, 0 failed, 3 iterations.
      """

  @apply-apply-1.4
  Scenario: gg apply outputs each line of a message of several paragraphs as its own progress line
    Given a fake model that says:
      """
      The build passed.

      7 of 7 scenarios passed,
      with 100% coverage.

      Generate: success. 1 specs generated, 2 files changed, 7 scenarios passed, 0 failed, 1 iterations.
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And stderr is empty
    And stdout is:
      """
      ⏺ The build passed.
      ⏺ 7 of 7 scenarios passed,
      ⏺ with 100% coverage.

      Generate: success. 1 specs generated, 2 files changed, 7 scenarios passed, 0 failed, 1 iterations.
      """

  @apply-apply-1.4
  Scenario: gg apply outputs each progress line as the agent says it
    Given a fake model that says "The specs are read." then waits before saying "Generate: success."
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I start "gg apply"
    Then stdout shows "⏺ The specs are read." while the model is still waiting
    When the model is allowed to finish
    Then the exit code is 0
    And stdout mentions "Generate: success."

  @apply-apply-1.4
  Scenario: the generate skill ends with the summary gg apply outputs
    Then the skill "generate" mentions "Generate: <success|failure>. <n> specs generated, <n> files changed, <n> scenarios passed, <n> failed, <n> iterations."

  @apply-apply-1.5
  Scenario Outline: gg apply refuses to generate any code while a spec is missing a bdd
    Given a file "specs/b.md" containing:
      """
      # b
      - 1.1 prints b
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/b.md 1.1"
    And I run "<command>"
    Then the exit code is 1
    And stdout is empty
    And stderr is "gg: refusing to generate: 1 specs are missing a bdd (specs/b.md). Run `gg plan` first."
    And the model was not asked

    Examples:
      | command           |
      | gg apply          |
      | gg apply --force  |

  @apply-apply-3.1
  Scenario: gg apply refuses to generate while a rejected fix leaves a plan change outstanding
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}] |
      | done                                                                           |
    When I run "gg apply" and press "n"
    Then the exit code is 1
    And stdout mentions "Lint: 0 changed, 1 rejected, 0 previously passing (ignored)."
    And stderr mentions "refusing to generate"
    And stderr mentions "Run `gg plan --fix` first"
    And the model was asked 1 time

  @apply-apply-3.1
  Scenario: gg apply --force generates even if plan changes are outstanding
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}] |
      | done                                                                           |
    When I run "gg apply --force" and press "n"
    Then the exit code is 0
    And stderr is empty
    And stdout mentions "Lint: 0 changed, 1 rejected, 0 previously passing (ignored)."
    And stdout mentions "⏺ done"
    And the model was asked, in its request 2, to follow the skill "generate"

  @apply-apply-3.2 @apply-apply-3.2.1
  Scenario: gg apply --verbose logs all output
    Given a fake model that in turn:
      | thinks |            |
      | calls  | read       |
      | calls  | read       |
      | runs   | git status |
      | says   | done       |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply --verbose"
    Then the exit code is 0
    And stdout is "⏺ done"
    And the running log on stderr is:
      """
      thinking ...
      reading 2 files ...
      bash(git status) ...
      """

  @apply-apply-3.2 @apply-apply-3.2.1
  Scenario: gg apply --verbose logs all output of planning as well
    Given a fake model that in turn:
      | says | I'll check the specs. |
      | runs | true                  |
      | says | []                    |
      | ends |                       |
      | says | done                  |
    When I run "gg apply --verbose"
    Then the exit code is 0
    And stdout is:
      """
      I'll check the specs.
      []

      No fixes suggested. Specs pass plan.

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).
      ⏺ done
      """
    And the running log on stderr is:
      """
      bash(true) ...
      """

  @apply-apply-3.2
  Scenario: gg apply without --verbose logs only what the agent says
    Given a fake model that in turn:
      | thinks |            |
      | calls  | read       |
      | runs   | git status |
      | says   | done       |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And stdout is "⏺ done"
    And stderr is empty

  @apply-apply-2.1
  Scenario: the evals have an eval scaffolding a new app with mktemp, adding a feature and applying it
    Then the eval harness has the eval "apply-apply-2.1" "scaffolds a new app (using mktemp), adds a new feature and `gg apply` is successful"
    And the eval harness runs "mktemp" with "-d"
    And the eval harness runs gg with the arguments "init"
    And the eval harness runs gg with the arguments "scaffold feature my-new-feature"
    And the eval harness runs gg with the arguments "apply"

  @apply-apply-2.1
  Scenario: the eval of gg apply passes with the gg under test when its model plans, writes the bdds and generates
    Given a fake model that in turn:
      | says   | []                                                                                                 |
      | ends   |                                                                                                    |
      | writes | tests/bdd/features/specs.feature                                                                   |
      | writes | tests/bdd/features/my-new-feature.feature                                                          |
      | says   | I wrote the bdds.                                                                                  |
      | ends   |                                                                                                    |
      | says   | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    Then the eval harness's eval "apply-apply-2.1" passes with the gg under test and the fake model

  @apply-apply-2.1
  Scenario: the eval of gg apply fails when gg apply fails
    Given a fake model that fails with "boom"
    Then the eval harness's eval "apply-apply-2.1" fails with the gg under test and the fake model

  @apply-apply-2.2
  Scenario: the evals have an eval verifying that the output of gg apply, as it generates, matches its template
    Then the eval harness has the eval "apply-apply-2.2" "verifies that generate output matches `./output.tpl`"
    And the eval harness checks gg apply output against "specs/apply/output.tpl"
    And the eval harness runs gg with the arguments "plan --fix"
    And the eval harness runs gg with the arguments "apply"

  @apply-apply-2.2
  Scenario: the eval accepts gg apply output that matches the template
    Then the eval harness accepts as gg apply output:
      """
      ⏺ specs/my-new-feature.md 1.1 is new, so I'll add its src.
      ⏺ The scenario passes, so the generated src matches the specs.

      Generate: success. 2 specs generated, 6 files changed, 5 scenarios passed, 0 failed, 1 iterations.
      """

  @apply-apply-2.2
  Scenario Outline: the eval rejects gg apply output that does not match the template
    Then the eval harness rejects as gg apply output "<output>"

    Examples:
      | output                                                                                                         |
      | ⏺ done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.    |
      | ⏺ done\nsome other line\n\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
      | ⏺ done\n\nGenerate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 1 iterations.  |
      | ⏺ done\n\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.\n⏺ more |
      | ⏺ done\n\nGenerate: success. n specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.  |

  @apply-apply-2.2
  Scenario: the eval of the output of gg apply passes with the gg under test when its model plans, writes the bdds and generates
    Given a fake model that in turn:
      | says   | []                                                                                                 |
      | ends   |                                                                                                    |
      | writes | tests/bdd/features/specs.feature                                                                   |
      | writes | tests/bdd/features/my-new-feature.feature                                                          |
      | says   | I wrote the bdds.                                                                                  |
      | ends   |                                                                                                    |
      | says   | The app is generated.                                                                              |
      | says   | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    Then the eval harness's eval "apply-apply-2.2" passes with the gg under test and the fake model

  @apply-apply-2.2
  Scenario: the eval of the output of gg apply fails with a gg that does nothing
    Then the eval harness's eval "apply-apply-2.2" fails with a gg that does nothing
