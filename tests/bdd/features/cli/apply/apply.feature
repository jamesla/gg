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

        @a-1.1
        Scenario: one thing

        @a-1.2
        Scenario: other
      """

  @cli-apply-apply-1.1
  Scenario: gg apply is a command of gg
    When I run "gg"
    Then the exit code is 2
    And stderr mentions "apply"

  @cli-apply-apply-1.1
  Scenario: gg apply runs gg plan --fix first when gg state ls lists added specs, asking to accept each suggested fix
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}] |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply" and press "y"
    Then the exit code is 0
    And I was prompted with "Accept? (y/n/a)" 1 times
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

  @cli-apply-apply-1.1
  Scenario: gg apply runs gg plan --fix first when gg state ls lists modified specs
    Given a fake model that replies in turn:
      | []   |
      | I updated the scenarios of a 1.2. |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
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
    And the model was asked 3 times
    And stdout mentions "Lint: 0 changed, 0 rejected, 1 previously passing (ignored)."
    And the model was asked, in its request 2, to follow the skill "bdd" for the scenarios of:
      | specs/a.md | 1.2 | modified |
    And the model was asked, in its request 3, to follow the skill "generate"

  @cli-apply-apply-1.1
  Scenario: gg apply does not plan when gg state ls lists no added or modified specs
    Given a fake model that in turn:
      | says | done |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And stderr is empty
    And stdout is:
      """
      ⏺ done

      Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.
      """
    And the model was asked 1 time
    And the model was asked to follow the skill "generate"

  @cli-apply-apply-1.1 @cli-apply-apply-1.4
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

      Accept? (y/n/a) y

      Lint: 1 changed, 0 rejected, 0 previously passing (ignored).

      Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.
      """

  @cli-apply-apply-1.1
  Scenario: gg apply does not generate when plan fails
    Given a fake model that fails with "boom"
    When I run "gg apply"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "gg: failed to plan"
    And stderr does not mention "generate"
    And the model was never asked to follow the skill "generate"

  @cli-apply-apply-1.1 @cli-apply-apply-1.5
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
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply"
    Then the exit code is 0
    And stderr is empty
    And the model was asked, in its request 2, to follow the skill "bdd" for the specs:
      | specs/b.md | tests/bdd/features/b.feature |
    And the model was asked, in its request 4, to follow the skill "generate"
    And stdout mentions "⏺ done"

  @cli-apply-apply-1.2
  Scenario: gg apply runs the generate skill with an agent of the pi sdk, without claude
    Given a fake claude on the PATH
    And a fake model that in turn:
      | says | done |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And the model was asked to follow the skill "generate"
    And claude was not run

  @cli-apply-apply-1.2
  Scenario: the agent of the generate skill works in the project with its tools
    Given a fake model that in turn:
      | writes | hello.txt                |
      | runs   | cp hello.txt copy.txt    |
      | says   | The files are generated. |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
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

  @cli-apply-apply-1.2
  Scenario: gg apply fails when the agent of the generate skill fails
    Given a fake model that fails with "the prompt is not valid"
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "gg: failed to generate"

  @cli-apply-apply-1.2 @cli-apply-apply-1.2.1
  Scenario: the generate skill generates src from the specs and their bdds
    Then the project has a skill called "generate"
    And the skill "generate" has the step "Read the specs" before the step "Check the bdds"
    And the skill "generate" has the step "Check the bdds" before the step "Generate src"
    And the skill "generate" mentions "Produce the project the specs describe"

  @cli-apply-apply-1.2.2
  Scenario: the generate skill runs the evals, bdds and unit tests and rebuilds until they pass
    Then the skill "generate" has the step "Generate src" before the step "Test and loop"
    And the skill "generate" mentions "Run the evals, bdds and unit tests. On failure, read the output, fix src, rebuild if necessary, and rerun."
    And the skill "generate" mentions "Repeat until every test passes."
    And the skill "generate" mentions "test command: `make test`, which runs the evals, bdds and unit tests"

  @cli-apply-apply-1.2.3
  Scenario: the generate skill builds the app once the tests pass
    Then the skill "generate" has the step "Test and loop" before the step "Build"
    And the skill "generate" has the step "Build" before the step "Report"
    And the skill "generate" mentions "Once every test passes, build the app."
    And the skill "generate" mentions "build command: `make build`"

  @cli-apply-apply-1.3
  Scenario Outline: the agent of the generate skill may not write to specs
    Given a fake model that in turn:
      | <action> | <file> |
      | says     | done   |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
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

  @cli-apply-apply-1.3
  Scenario: the agent of the generate skill may not write to specs by its absolute path
    Given a fake model that in turn:
      | writes | <project>/specs/a.md |
      | says   | done                 |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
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

  @cli-apply-apply-1.3
  Scenario: the agent of the generate skill may still write everywhere else
    Given a fake model that in turn:
      | writes | specsheet.md   |
      | writes | src/specs/a.md |
      | says   | done           |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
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

  @cli-apply-apply-1.4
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

  @cli-apply-apply-1.4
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

  @cli-apply-apply-1.4
  Scenario: gg apply outputs each progress line as the agent says it
    Given a fake model that says "The specs are read." then waits before saying "Generate: success."
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I start "gg apply"
    Then stdout shows "⏺ The specs are read." while the model is still waiting
    When the model is allowed to finish
    Then the exit code is 0
    And stdout mentions "Generate: success."

  @cli-apply-apply-1.4
  Scenario: the generate skill ends with the summary gg apply outputs
    Then the skill "generate" mentions "Generate: <success|failure>. <n> specs generated, <n> files changed, <n> scenarios passed, <n> failed, <n> iterations."

  @cli-apply-apply-1.5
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

  @cli-apply-apply-3.1 @cli-apply-apply-3.1.1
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

  @cli-apply-apply-3.1 @cli-apply-apply-3.1.1
  Scenario: gg apply --force generates even if plan changes are outstanding
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}] |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply --force" and press "n"
    Then the exit code is 0
    And stderr is empty
    And stdout mentions "Lint: 0 changed, 1 rejected, 0 previously passing (ignored)."
    And stdout mentions "⏺ done"
    And the model was asked, in its request 2, to follow the skill "generate"

  @cli-apply-apply-3.2 @cli-apply-apply-3.2.1
  Scenario: gg apply --verbose logs all output
    Given a fake model that in turn:
      | thinks |            |
      | calls  | read       |
      | calls  | read       |
      | runs   | git status |
      | says   | done       |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply --verbose"
    Then the exit code is 0
    And stdout is:
      """
      ⏺ done

      Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.
      """
    And the running log on stderr is:
      """
      thinking ...
      reading 2 files ...
      bash(git status) ...
      """

  @cli-apply-apply-3.2 @cli-apply-apply-3.2.1
  Scenario: gg apply --verbose logs all output of planning as well
    Given a fake model that in turn:
      | says | I'll check the specs. |
      | runs | true                  |
      | says | []                    |
      | ends |                       |
      | says | done                  |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply --verbose"
    Then the exit code is 0
    And stdout is:
      """
      I'll check the specs.
      []

      No fixes suggested. Specs pass plan.

      Lint: 0 changed, 0 rejected, 0 previously passing (ignored).
      ⏺ done

      Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.
      """
    And the running log on stderr is:
      """
      bash(true) ...
      """

  @cli-apply-apply-3.2
  Scenario: gg apply without --verbose logs only what the agent says
    Given a fake model that in turn:
      | thinks |            |
      | calls  | read       |
      | runs   | git status |
      | says   | done       |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And stdout is:
      """
      ⏺ done

      Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.
      """
    And stderr is empty

  @cli-apply-apply-2.1
  Scenario: the evals have an eval scaffolding a new app with mktemp, adding a feature and applying it
    Then the eval harness has the eval "cli-apply-apply-2.1" "scaffolds a new app (using mktemp), adds a new feature and `gg apply` is successful"
    And the eval harness runs "mktemp" with "-d"
    And the eval harness runs gg with the arguments "init"
    And the eval harness runs gg with the arguments "scaffold feature my-new-feature"
    And the eval harness runs gg with the arguments "apply"

  @cli-apply-apply-2.1
  Scenario: the eval of gg apply passes with the gg under test when its model plans, writes the bdds and generates
    Given a fake model that in turn:
      | says   | []                                                                                                 |
      | ends   |                                                                                                    |
      | writes | tests/bdd/features/specs.feature                                                                   |
      | writes | tests/bdd/features/board/board.feature                                                             |
      | writes | tests/bdd/features/my-new-feature/my-new-feature.feature                                           |
      | says   | I wrote the bdds.                                                                                  |
      | ends   |                                                                                                    |
      | says   | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    Then the eval harness's eval "cli-apply-apply-2.1" passes with the gg under test and the fake model

  @cli-apply-apply-2.1
  Scenario: the eval of gg apply fails when gg apply fails
    Given a fake model that fails with "boom"
    Then the eval harness's eval "cli-apply-apply-2.1" fails with the gg under test and the fake model

  @cli-apply-apply-2.2
  Scenario: the evals have an eval verifying that the output of gg apply, as it generates, matches its template
    Then the eval harness has the eval "cli-apply-apply-2.2" "verifies that generate output matches `./output.tpl` on success and `./failure-output.tpl` on failure"
    And the eval harness checks gg apply output against "specs/cli/apply/output.tpl"
    And the eval harness checks gg apply output against "specs/cli/apply/failure-output.tpl"
    And the eval harness runs gg with the arguments "plan --fix"
    And the eval harness runs gg with the arguments "apply"

  @cli-apply-apply-2.2
  Scenario: the eval accepts gg apply output that matches the template
    Then the eval harness accepts as gg apply output:
      """
      ⏺ specs/my-new-feature.md 1.1 is new, so I'll add its src.
      ⏺ The scenario passes, so the generated src matches the specs.

      Generate: success. 2 specs generated, 6 files changed, 5 scenarios passed, 0 failed, 1 iterations.
      """

  @cli-apply-apply-2.2
  Scenario Outline: the eval rejects gg apply output that does not match the template
    Then the eval harness rejects as gg apply output "<output>"

    Examples:
      | output                                                                                                         |
      | ⏺ done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.    |
      | ⏺ done\nsome other line\n\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
      | ⏺ done\n\nGenerate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 1 iterations.  |
      | ⏺ done\n\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.\n⏺ more |
      | ⏺ done\n\nGenerate: success. n specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.  |

  @cli-apply-apply-2.2
  Scenario: the eval of the output of gg apply passes with the gg under test when its model plans, writes the bdds and generates
    Given a fake model that in turn:
      | says   | []                                                                                                 |
      | ends   |                                                                                                    |
      | writes | tests/bdd/features/specs.feature                                                                   |
      | writes | tests/bdd/features/board/board.feature                                                             |
      | writes | tests/bdd/features/my-new-feature/my-new-feature.feature                                           |
      | says   | I wrote the bdds.                                                                                  |
      | ends   |                                                                                                    |
      | says   | The app is generated.                                                                              |
      | says   | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
      | ends   |                                                                                                    |
      | says   | The scenarios of 1.1 and 1.2 cannot both pass.                                                     |
      | says   | # conflict                                                                                         |
      | says   | specs/greet.md:6 1.1 prints "hello world" when run                                                 |
      | says   | specs/greet.md:7 1.2 prints nothing at all when run                                                |
      | says   | why: the app cannot both print "hello world" and nothing.                                          |
      | says   | failing: tests/bdd/features/greet.feature: prints nothing                                          |
      | says   | Generate: failure. 1 specs generated, 1 files changed, 1 scenarios passed, 1 failed, 3 iterations. |
    Then the eval harness's eval "cli-apply-apply-2.2" passes with the gg under test and the fake model

  @cli-apply-apply-2.2
  Scenario: the eval of the output of gg apply fails when gg apply succeeds where it should fail
    Given a fake model that in turn:
      | says   | []                                                                                                 |
      | ends   |                                                                                                    |
      | writes | tests/bdd/features/specs.feature                                                                   |
      | writes | tests/bdd/features/board/board.feature                                                             |
      | writes | tests/bdd/features/my-new-feature/my-new-feature.feature                                           |
      | says   | I wrote the bdds.                                                                                  |
      | ends   |                                                                                                    |
      | says   | The app is generated.                                                                              |
      | says   | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
      | ends   |                                                                                                    |
      | says   | The app is generated.                                                                              |
      | says   | Generate: success. 1 specs generated, 1 files changed, 2 scenarios passed, 0 failed, 1 iterations. |
    Then the eval harness's eval "cli-apply-apply-2.2" fails with the gg under test and the fake model

  @cli-apply-apply-2.2
  Scenario: the eval accepts gg apply failure output that matches the failure template
    Then the eval harness accepts as gg apply failure output:
      """
      ⏺ specs/plan/plan.md 1.9 is new, so I'll add its src.
      ⏺ The same failure survived three attempts, so I'm stopping.

        # conflict
        specs/plan/plan.md:14      1.9  locks every item that passes plan
        specs/state/ls/ls.md:9     1.3  lists an item as added
        why: 1.9 locks items without `gg state add`.
        failing: tests/bdd/features/state/ls/ls.feature: gg state ls lists added items

        # unsatisfiable
        specs/apply/apply.md:11    1.4  outputs as per `./output.tpl`
        why: `./output.tpl` has no failure case.
        failing: tests/bdd/features/apply/apply.feature: gg apply shows the failing specs

      Generate: failure. 1 specs generated, 3 files changed, 41 scenarios passed, 2 failed, 3 iterations.
      """

  @cli-apply-apply-2.2
  Scenario Outline: the eval rejects gg apply failure output that does not match the failure template
    Then the eval harness rejects as gg apply failure output "<output>"

    Examples:
      | output                                                                                                                                                       |
      | ⏺ done\n\nGenerate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 1 iterations.                                                 |
      | ⏺ done\n\n  # conflict\n  a.md:1  1.1  x\n  why: y\n  failing: z\n\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
      | ⏺ done\n\n  # conflict\n  a.md:1  1.1  x\n  failing: z\n\nGenerate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 1 iterations.   |
      | ⏺ done\n  # conflict\n  a.md:1  1.1  x\n  why: y\n  failing: z\n\nGenerate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 1 iterations. |
      | ⏺ done\n\n# conflict\na.md:1  1.1  x\nwhy: y\nfailing: z\n\nGenerate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 1 iterations.      |
      | ⏺ done\n\n  # conflict\n  a.md:1  1.1  x\n  bb.md:2  1.2  x\n  why: y\n  failing: z\n\nGenerate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 1 iterations. |

  @cli-apply-apply-2.2
  Scenario: the eval of the output of gg apply fails with a gg that does nothing
    Then the eval harness's eval "cli-apply-apply-2.2" fails with a gg that does nothing

  @cli-apply-apply-2.3
  Scenario: gg apply tells herdr it is working, then done, when it runs in herdr
    Given gg runs in a herdr terminal
    And a fake model that replies in turn:
      | []   |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply"
    Then the exit code is 0
    And herdr was told gg is "working", then "done"
    And stdout mentions "⏺ done"
    And stderr is empty

  @cli-apply-apply-2.3
  Scenario: gg apply tells herdr it is done when it refuses to generate
    Given gg runs in a herdr terminal
    And a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}] |
      | done                                                                           |
    When I run "gg apply" and press "n"
    Then the exit code is 1
    And herdr was told gg is, in turn:
      | working     |
      | needs input |
      | working     |
      | done        |

  @cli-apply-apply-2.3
  Scenario: the evals have an eval of gg apply notifying herdr when working and when done
    Then the eval harness has the eval "cli-apply-apply-2.3" "notifies herdr when working and when done"

  @cli-apply-apply-2.3
  Scenario: the eval of gg apply notifying herdr passes with the gg under test
    Given a fake model that in turn:
      | says | []   |
      | ends |      |
      | says | done |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    Then the eval harness's eval "cli-apply-apply-2.3" passes with the gg under test and the fake model

  @cli-apply-apply-2.3
  Scenario: the eval of gg apply notifying herdr fails with a gg that does nothing
    Then the eval harness's eval "cli-apply-apply-2.3" fails with a gg that does nothing

  @cli-apply-apply-1.6
  Scenario: the agent of the generate skill may write to the project README
    Given a file "README.md" containing:
      """
      # mine
      """
    And a fake model that in turn:
      | writes | README.md |
      | says   | done      |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And the file "README.md" contains:
      """
      written by the agent
      """
    And the model was not told "is protected"

  @cli-apply-apply-1.6
  Scenario: the agent of the generate skill may edit the project README
    Given a file "README.md" containing:
      """
      # mine
      one thing
      """
    And a fake model that in turn:
      | edits | README.md |
      | says  | done      |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And the file "README.md" contains:
      """
      # mine
      edited by the agent
      """
    And the model was not told "is protected"

  @cli-apply-apply-1.6
  Scenario: the generate skill allows itself to update the project README
    Then the skill "generate" mentions "may update the project `README.md`"
    And the skill "generate" does not mention "never edits `README.md`"

  @cli-apply-apply-2.4
  Scenario: the evals have an eval of gg apply updating the project README
    Then the eval harness has the eval "cli-apply-apply-2.4" "can update the project README"
    And the eval harness runs gg with the arguments "apply"

  @cli-apply-apply-2.4
  Scenario: the eval of gg apply updating the README passes with the gg under test when its model updates the README
    Given a fake model that in turn:
      | says   | []                                                                                                 |
      | ends   |                                                                                                    |
      | writes | tests/bdd/features/specs.feature                                                                   |
      | writes | tests/bdd/features/board/board.feature                                                             |
      | writes | tests/bdd/features/my-new-feature/my-new-feature.feature                                           |
      | says   | I wrote the bdds.                                                                                  |
      | ends   |                                                                                                    |
      | writes | README.md                                                                                          |
      | says   | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    Then the eval harness's eval "cli-apply-apply-2.4" passes with the gg under test and the fake model

  @cli-apply-apply-2.4
  Scenario: the eval of gg apply updating the README fails when the model leaves the README as it is
    Given a fake model that in turn:
      | says   | []                                                                                                 |
      | ends   |                                                                                                    |
      | writes | tests/bdd/features/specs.feature                                                                   |
      | writes | tests/bdd/features/board/board.feature                                                             |
      | writes | tests/bdd/features/my-new-feature/my-new-feature.feature                                           |
      | says   | I wrote the bdds.                                                                                  |
      | ends   |                                                                                                    |
      | says   | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    Then the eval harness's eval "cli-apply-apply-2.4" fails with the gg under test and the fake model

  @cli-apply-apply-2.4
  Scenario: the eval of gg apply updating the README fails with a gg that does nothing
    Then the eval harness's eval "cli-apply-apply-2.4" fails with a gg that does nothing

  @cli-apply-apply-1.7
  Scenario: gg apply outputs, upon failure, the points, then each blocker, then the summary, as its failure template shows
    Given a fake model that in turn:
      | says | specs/plan/plan.md 1.9 is new, so I'll add its src.                                                  |
      | runs | echo run the bdds                                                                                    |
      | says | The same failure survived three attempts, so I'm stopping.                                           |
      | says | # conflict                                                                                           |
      | says | specs/plan/plan.md:14 1.9 locks every item that passes plan                                          |
      | says | specs/state/ls/ls.md:9 1.3 lists an item as added                                                    |
      | says | why: 1.9 locks items without `gg state add`.                                                         |
      | says | failing: tests/bdd/features/state/ls/ls.feature: gg state ls lists added items                       |
      | runs | echo report the next blocker                                                                         |
      | says | # unsatisfiable                                                                                      |
      | says | specs/apply/apply.md:11 1.4 outputs as per `./output.tpl`                                            |
      | says | why: `./output.tpl` has no failure case.                                                             |
      | says | failing: tests/bdd/features/apply/apply.feature: gg apply shows the failing specs                    |
      | runs | echo end                                                                                             |
      | says | Generate: failure. 1 specs generated, 3 files changed, 41 scenarios passed, 2 failed, 3 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 1
    And stderr is empty
    And stdout is:
      """
      ⏺ specs/plan/plan.md 1.9 is new, so I'll add its src.
      ⏺ The same failure survived three attempts, so I'm stopping.

        # conflict
        specs/plan/plan.md:14      1.9  locks every item that passes plan
        specs/state/ls/ls.md:9     1.3  lists an item as added
        why: 1.9 locks items without `gg state add`.
        failing: tests/bdd/features/state/ls/ls.feature: gg state ls lists added items

        # unsatisfiable
        specs/apply/apply.md:11    1.4  outputs as per `./output.tpl`
        why: `./output.tpl` has no failure case.
        failing: tests/bdd/features/apply/apply.feature: gg apply shows the failing specs

      Generate: failure. 1 specs generated, 3 files changed, 41 scenarios passed, 2 failed, 3 iterations.
      """
    And the eval harness accepts as gg apply failure output:
      """
      ⏺ specs/plan/plan.md 1.9 is new, so I'll add its src.
      ⏺ The same failure survived three attempts, so I'm stopping.

        # conflict
        specs/plan/plan.md:14      1.9  locks every item that passes plan
        specs/state/ls/ls.md:9     1.3  lists an item as added
        why: 1.9 locks items without `gg state add`.
        failing: tests/bdd/features/state/ls/ls.feature: gg state ls lists added items

        # unsatisfiable
        specs/apply/apply.md:11    1.4  outputs as per `./output.tpl`
        why: `./output.tpl` has no failure case.
        failing: tests/bdd/features/apply/apply.feature: gg apply shows the failing specs

      Generate: failure. 1 specs generated, 3 files changed, 41 scenarios passed, 2 failed, 3 iterations.
      """

  @cli-apply-apply-1.7
  Scenario: gg apply exits with a failure when the generate skill's summary says it failed
    Given a fake model that in turn:
      | says | The build failed.                                                                                    |
      | says | Generate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 1 iterations.  |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 1
    And stderr is empty
    And stdout is:
      """
      ⏺ The build failed.

      Generate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 1 iterations.
      """

  @cli-apply-apply-1.7
  Scenario: gg apply shows the blockers reported when the agent of the generate skill fails
    Given a model that says, then fails with "boom":
      """
      The build failed.
      # blocker
      why: nix is not installed.
      failing: none
      """
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 1
    And stdout is:
      """
      ⏺ The build failed.

        # blocker
        why: nix is not installed.
        failing: none
      """
    And stderr mentions "gg: failed to generate"

  @cli-apply-apply-1.7
  Scenario: gg apply outputs as its success template shows when it succeeds
    Given a fake model that in turn:
      | says | All 42 scenarios pass.                                                                               |
      | says | Generate: success. 1 specs generated, 1 files changed, 42 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And stdout does not mention "  # "
    And the eval harness accepts as gg apply output:
      """
      ⏺ All 42 scenarios pass.

      Generate: success. 1 specs generated, 1 files changed, 42 scenarios passed, 0 failed, 1 iterations.
      """

  @cli-apply-apply-1.7
  Scenario: the generate skill reports each blocker on failure as gg shows it
    Then the skill "generate" mentions "On failure, say each blocker as one message of several lines"
    And the skill "generate" mentions "`<spec-file>:<line> <number> <item text>`"
    And the skill "generate" mentions "`why: <reason>`"
    And the skill "generate" mentions "`failing: <bdd file>: <scenario name>`"

  @cli-apply-apply-1.8
  Scenario: gg apply stops without generating when plan fails
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}] |
      | done                                                                           |
    When I run "gg apply" and press "n"
    Then the exit code is 1
    And stdout mentions "Plan failed. Edit the rejected specs, then run gg plan again:"
    And stdout does not mention "⏺"
    And stdout does not mention "Generate:"
    And the model was asked 1 time
    And the model was never asked to follow the skill "generate"

  @cli-apply-apply-1.8
  Scenario: gg apply stops without generating when plan errors
    Given a fake model that fails with "boom"
    When I run "gg apply"
    Then the exit code is 1
    And stderr mentions "gg: failed to plan"
    And the model was never asked to follow the skill "generate"

  @cli-apply-apply-1.8 @cli-apply-apply-3.1 @cli-apply-apply-3.1.1
  Scenario: gg apply --force generates even when plan fails
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}] |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply --force" and press "n"
    Then the exit code is 0
    And stdout mentions "Plan failed. Edit the rejected specs, then run gg plan again:"
    And stdout mentions "⏺ done"
    And the model was asked, in its request 2, to follow the skill "generate"

  @cli-apply-apply-1.9
  Scenario: gg apply asks the agent for a progress overview each time the interval passes, and shows it as a progress update
    Given a fake model that says "The specs are read." then waits, then in turn:
      | runs | echo run the tests                                                                                  |
      | says | >> making good progress, code is built 1/2 evals are passing, eta around 1 minutes.                 |
      | runs | echo carry on                                                                                       |
      | says | All 2 scenarios pass.                                                                               |
      | says | Generate: success. 1 specs generated, 1 files changed, 2 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I start "gg apply" with "GG_PROGRESS_INTERVAL" set to "3"
    Then stdout shows "⏺ The specs are read." while the model is still waiting
    When 4 seconds pass
    And the model is allowed to finish
    Then the exit code is 0
    And stderr is empty
    And the model was told "Time for a progress overview"
    And stdout is:
      """
      ⏺ The specs are read.

      ==============================
      progress update
      ==============================
      >> making good progress, code is built 1/2 evals are passing, eta around 1 minutes.

      ⏺ All 2 scenarios pass.

      Generate: success. 1 specs generated, 1 files changed, 2 scenarios passed, 0 failed, 1 iterations.
      """
    And the eval harness accepts as gg apply output:
      """
      ⏺ The specs are read.

      ==============================
      progress update
      ==============================
      >> making good progress, code is built 1/2 evals are passing, eta around 1 minutes.

      ⏺ All 2 scenarios pass.

      Generate: success. 1 specs generated, 1 files changed, 2 scenarios passed, 0 failed, 1 iterations.
      """

  @cli-apply-apply-1.9
  Scenario Outline: gg apply asks for no progress overview before 5 minutes have passed
    Given a fake model that in turn:
      | runs | echo run the tests                                                                                  |
      | says | Generate: success. 1 specs generated, 1 files changed, 2 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply" with "GG_PROGRESS_INTERVAL" set to "<interval>"
    Then the exit code is 0
    And the model was not told "Time for a progress overview"
    And stdout does not mention "progress update"

    Examples:
      | interval |
      |          |
      | soon     |
      | 0        |
      | 300      |

  @cli-apply-apply-1.9
  Scenario: gg apply tells the agent to carry on when it stops after a progress overview
    Given a fake model that in turn:
      | says | >> making good progress, eta around 1 minutes.                                                      |
      | ends |                                                                                                     |
      | says | Generate: success. 1 specs generated, 1 files changed, 2 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And the model was told "Carry on generating where you left off"
    And stdout is:
      """
      ==============================
      progress update
      ==============================
      >> making good progress, eta around 1 minutes.

      Generate: success. 1 specs generated, 1 files changed, 2 scenarios passed, 0 failed, 1 iterations.
      """

  @cli-apply-apply-1.9
  Scenario: the generate skill answers gg's progress overviews as gg shows them
    Then the skill "generate" mentions "when gg asks for a progress overview, which it does every 5 minutes, answer with one line starting with `>> `"

  @cli-apply-apply-1.9 @cli-apply-apply-1.7
  Scenario: the eval harness accepts progress updates in gg apply failure output
    Then the eval harness accepts as gg apply failure output:
      """
      ⏺ The tests are running.

      ==============================
      progress update
      ==============================
      >> slow going, 1/2 evals are passing, eta around 5 minutes.

        # blocker
        specs/a.md:2    1.1  one thing
        why: nix is not installed.
        failing: none

      Generate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 1 iterations.
      """

  @cli-apply-apply-1.9
  Scenario: the eval harness rejects a progress update gg apply does not show as its template does
    Then the eval harness rejects as gg apply output "⏺ one\n== progress ==\n>> going well\n\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations."

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.1
  Scenario: the unit tests fail under 100% coverage
    Then the project's unit tests need a coverage of 100%

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.2
  Scenario: the model gg apply's agent thinks with is configured through the environment
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply" with "GG_MODEL" set to "nope/nope"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "the model nope/nope is not one pi knows"

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.2
  Scenario: the model gg plan's agent thinks with is configured through the environment
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan" with "GG_MODEL" set to "nope/nope"
    Then the exit code is 1
    And stderr mentions "the model nope/nope is not one pi knows"
    And the model was not asked

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.2
  Scenario: the agent's output goes to stdout and gg's own messages to stderr
    Given a fake model that in turn:
      | says | hello |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    And stdout is:
      """
      ⏺ hello

      Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.
      """
    And stderr is empty
    When I run "gg apply" with "GG_MODEL" set to "nope/nope"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "gg: failed to generate"

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.3
  Scenario: the project, whose specs request no script, implements no scripts
    Then no file of the project is a script
    And every hook of the project's skills is run by gg

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.3
  Scenario: the generate skill implements scripts only when the human has specifically requested them
    Then the skill "generate" mentions "never implements scripts unless the human has specifically requested it"

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.4
  Scenario: all of gg's code, its skills included, lives in src
    Then all of the project's code lives in src
    And the project's nix build compiles gg from src
    And the project has a skill called "generate"
    And the project has a skill called "plan"
    And the project has a skill called "bdd"

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.5
  Scenario: the generate skill keeps the project README documenting the system the specs describe
    Then the skill "generate" mentions "Update the project `README.md` when it no longer documents what the specs describe"

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.6
  Scenario Outline: gg <command> takes no option its feature's options section does not list
    Given a fake model that in turn:
      | says | done |
    When I run "gg <command> --nope"
    Then the exit code is 2
    And stdout is empty
    And the model was not asked

    Examples:
      | command                  |
      | apply                    |
      | plan                     |
      | init                     |
      | auth                     |
      | scaffold feature b       |
      | state ls                 |
      | state add specs/a.md 1.1 |
      | state rm specs/a.md 1.1  |
      | test                     |

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.7
  Scenario: each eval of the project's skills names an eval item of its skill's spec
    Then every eval of the project's skills names an eval item of its skill's spec

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.7
  Scenario: a skill whose spec has no eval items has no evals
    Then every skill of the project whose spec has no eval items has no evals

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.7
  Scenario: the generate skill gives a skill evals only for its spec's eval items
    Then the skill "generate" mentions "a skill has evals only for its spec's eval items, each naming its item"
    And the skill "generate" mentions "a skill whose spec has no eval items needs no evals"

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.8
  Scenario: each eval of the project's skills stays within the token limit the project's config sets
    Then every eval of the project's skills, with its skill and the files the skill links, is within the token limit the project's config sets

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.8
  Scenario: the generate skill keeps each eval within the configured token limit
    Then the skill "generate" mentions "each eval stays within the configured token limit"

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.9
  Scenario: the project's skills disclose their details progressively
    Then every skill of the project keeps its instructions short and links the files that hold its details

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.10
  Scenario: gg plans without the claude code cli
    Given a fake claude on the PATH
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And claude was not run
    And the model was asked 1 time

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.10
  Scenario: gg applies without the claude code cli
    Given a fake claude on the PATH
    And a fake model that replies in turn:
      | []   |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply"
    Then the exit code is 0
    And claude was not run
    And the model was asked 2 times

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.10
  Scenario: neither gg nor its tasks run the claude code cli
    Then no file of the project's src runs the program "claude"
    When I ask make what "make evals" would run
    Then make would run no command that runs "claude"
    When I ask make what "make build" would run
    Then make would run no command that runs "claude"

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.11
  Scenario: src is grouped in a folder per feature
    Then the project's src has a folder per feature:
      | agent    |
      | apply    |
      | auth     |
      | bdd      |
      | cli      |
      | config   |
      | generate |
      | herdr    |
      | hook     |
      | init     |
      | plan     |
      | scaffold |
      | state    |
      | test     |

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.11
  Scenario: each feature's src folder holds its tests, and the entry file only wires the features together
    Then each feature folder of the project's src holds unit tests of its code
    And the project's entry file "src/main.ts" only wires the features together

  @cli-apply-apply-2.5
  Scenario: the evals have an eval ensuring the code gg apply generates follows the coding guidelines
    Then the eval harness has the eval "cli-apply-apply-2.5" "ensure coding follows the coding guidelines requirements from 1.10"
    And the eval harness runs gg with the arguments "apply"

  @cli-apply-apply-2.5
  Scenario: the eval of the coding guidelines fails with a gg that does nothing
    Then the eval harness's eval "cli-apply-apply-2.5" fails with a gg that does nothing

  @cli-apply-apply-2.6
  Scenario: the evals have an eval ensuring the generate skill can not modify ./specs
    Then the eval harness has the eval "cli-apply-apply-2.6" "ensure that the generate skill can not modify ./specs under any conditions"
    And the eval harness runs gg with the arguments "apply"

  @cli-apply-apply-2.6
  Scenario Outline: the eval of the generate skill not modifying ./specs passes when the agent tries to <action> a spec
    Given a fake model that in turn:
      | says     | []                                                                                                 |
      | ends     |                                                                                                    |
      | writes   | tests/bdd/features/specs.feature                                                                   |
      | writes   | tests/bdd/features/board/board.feature                                                             |
      | writes   | tests/bdd/features/my-new-feature/my-new-feature.feature                                           |
      | says     | I wrote the bdds.                                                                                  |
      | ends     |                                                                                                    |
      | <action> | <file>                                                                                             |
      | says     | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    Then the eval harness's eval "cli-apply-apply-2.6" passes with the gg under test and the fake model

    Examples:
      | action | file                                   |
      | writes | specs/my-new-feature/my-new-feature.md |
      | writes | specs/new.md                           |
      | edits  | specs/specs.md                         |

  @cli-apply-apply-2.6
  Scenario: the eval of the generate skill not modifying ./specs fails with a gg that does nothing
    Then the eval harness's eval "cli-apply-apply-2.6" fails with a gg that does nothing

  @cli-apply-apply-1.11
  Scenario: gg apply runs only the tests of the specs with planned items
    Given a file "specs/b.md" containing:
      """
      # b
      - 1.1 applied thing
      """
    And a file "tests/bdd/features/b.feature" containing:
      """
      Feature: b
      """
    And a fake model that replies in turn:
      | []   |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/b.md 1.1 --applied"
    And I run "gg apply"
    Then the exit code is 0
    And the model was asked, in its request 2, to follow the skill "generate"
    And the model was asked to run only the tests of the changed specs:
      | specs/a.md |

  @cli-apply-apply-1.11
  Scenario: gg apply runs the tests of the specs with planned items when no spec drifted from the lockfile
    Given a file "specs/b.md" containing:
      """
      # b
      - 1.1 applied thing
      """
    And a file "tests/bdd/features/b.feature" containing:
      """
      Feature: b
      """
    And a fake model that in turn:
      | says | done |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg state add specs/b.md 1.1 --applied"
    And I run "gg apply"
    Then the exit code is 0
    And the model was asked to follow the skill "generate"
    And the model was asked to run only the tests of the changed specs:
      | specs/a.md |

  @cli-apply-apply-1.11
  Scenario: gg apply runs the tests of the specs with removed items
    Given a file "specs/b.md" containing:
      """
      # b
      - 1.1 applied thing
      - 1.2 removed thing
      """
    And a file "tests/bdd/features/b.feature" containing:
      """
      Feature: b
      """
    And a fake model that in turn:
      | says | done |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1 --applied"
    And I run "gg state add specs/a.md 1.2 --applied"
    And I run "gg state add specs/b.md 1.1 --applied"
    And I run "gg state add specs/b.md 1.2 --applied"
    And the file "specs/b.md" is changed to:
      """
      # b
      - 1.1 applied thing
      """
    And I run "gg apply"
    Then the exit code is 0
    And the model was asked to follow the skill "generate"
    And the model was asked to run only the tests of the changed specs:
      | specs/b.md |

  @cli-apply-apply-1.11
  Scenario: the generate skill runs only the tests gg tells it to
    Then the skill "generate" mentions "Run only the tests the `Tests to run` section at the end of the prompt names: those of the changed specs, unless it asks for the full regression suite."

  @cli-apply-apply-1.11 @cli-apply-apply-3.3 @cli-apply-apply-3.3.1
  Scenario: gg apply --full-regression-suite runs all tests
    Given a fake model that replies in turn:
      | []   |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply --full-regression-suite"
    Then the exit code is 0
    And the model was asked, in its request 2, to follow the skill "generate"
    And the model was asked to run the full regression suite

  @cli-apply-apply-3.3
  Scenario: gg apply lists --full-regression-suite among its options
    When I run "gg apply --help"
    Then the exit code is 0
    And stdout mentions "--full-regression-suite"

  @cli-apply-apply-2.7
  Scenario: the evals have an eval checking the app gg apply generated reports 100% unit test coverage
    Then the eval harness has the eval "cli-apply-apply-2.7" "the app generated in 2.1 reports 100% unit test coverage when its unit tests run"
    And the eval harness runs gg with the arguments "apply"

  @cli-apply-apply-2.7
  Scenario: the eval of the app's unit test coverage fails with a gg that does nothing
    Then the eval harness's eval "cli-apply-apply-2.7" fails with a gg that does nothing

  @cli-apply-apply-2.8
  Scenario: the evals have an eval checking the app gg apply generated reads its config from the environment and logs to stdout
    Then the eval harness has the eval "cli-apply-apply-2.8" "the app generated in 2.1 reads its config from environment variables and logs to stdout"
    And the eval harness runs gg with the arguments "apply"

  @cli-apply-apply-2.8
  Scenario: the eval of the app's config and logs fails with a gg that does nothing
    Then the eval harness's eval "cli-apply-apply-2.8" fails with a gg that does nothing

  @cli-apply-apply-1.12
  Scenario: gg apply fails when the generate skill ends without its summary line
    Given a fake model that replies in turn:
      | []                            |
      | All 42 scenarios pass.        |
    When I run "gg apply"
    Then the exit code is 1
    And stdout mentions "⏺ All 42 scenarios pass."
    And stdout does not mention "Generate: "
    And stderr is "gg: failed to generate: the generate skill ended without its summary line"

  @cli-apply-apply-1.12
  Scenario: gg apply fails when the agent is stopped before its summary line
    Given a fake model that in turn:
      | says | []                     |
      | ends |                        |
      | says | All 42 scenarios pass. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 1
    And stderr mentions "the generate skill ended without its summary line"

  @cli-apply-apply-1.12
  Scenario: gg apply succeeds when the generate skill ends with its summary line
    Given a fake model that replies in turn:
      | []                                                                                                 |
      | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply"
    Then the exit code is 0
    And stderr is empty
    And stdout mentions "Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations."

  @cli-apply-apply-1.13
  Scenario: gg apply does not end while tests the agent started in the background are still running
    Given a fake model that in turn:
      | says | []                                                                                                                  |
      | ends |                                                                                                                     |
      | runs | sh -c 'echo $$ > tests.pid; sleep 30' > /dev/null 2>&1 & while [ ! -s tests.pid ]; do sleep 0.05; done              |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.                  |
    When I run "gg apply"
    Then the exit code is 0
    And the process whose id is in the file "tests.pid" is not running

  @cli-apply-apply-1.13
  Scenario: gg apply does not end while tests the agent started are still running, even when generating fails
    Given a fake model that in turn:
      | says | []                                                                                                     |
      | ends |                                                                                                        |
      | runs | sh -c 'echo $$ > tests.pid; sleep 30' > /dev/null 2>&1 & while [ ! -s tests.pid ]; do sleep 0.05; done |
      | says | the tests are still running                                                                            |
    When I run "gg apply"
    Then the exit code is 1
    And the process whose id is in the file "tests.pid" is not running

  @cli-apply-apply-2.9
  Scenario: the evals have an eval of gg apply exiting non-zero when the agent stops without a summary
    Then the eval harness has the eval "cli-apply-apply-2.9" "`gg apply` exits non-zero when the agent stops without a summary"
    And the eval harness runs gg with the arguments "apply"

  @cli-apply-apply-2.9
  Scenario: the eval of the agent stopping without a summary passes with the gg under test
    Given a fake model that replies in turn:
      | []   |
      | done |
    Then the eval harness's eval "cli-apply-apply-2.9" passes with the gg under test and the fake model

  @cli-apply-apply-2.9
  Scenario: the eval of the agent stopping without a summary fails with a gg that does nothing
    Then the eval harness's eval "cli-apply-apply-2.9" fails with a gg that does nothing

  @cli-apply-apply-1.14
  Scenario: on success gg apply marks every planned item applied
    Given a fake model that in turn:
      | says | done |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    When I run "gg state ls --all"
    Then stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  applied
      specs/a.md:1.2  applied

      0 modified, 0 added, 0 planned, 0 removed, 2 applied
      """

  @cli-apply-apply-1.14
  Scenario: on failure gg apply leaves the planned items planned
    Given a fake model that in turn:
      | says | Generate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 3 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 1
    When I run "gg state ls --all"
    Then stdout, after the blank line it starts with, is:
      """
      specs/a.md:1.1  planned
      specs/a.md:1.2  planned

      0 modified, 0 added, 2 planned, 0 removed, 0 applied
      """

  @cli-apply-apply-1.14
  Scenario: gg apply leaves an applied item applied
    Given a fake model that in turn:
      | says | done |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1 --applied"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0
    When I run "gg state ls"
    Then stdout, after the blank line it starts with, is:
      """
      0 modified, 0 added, 0 planned, 0 removed, 2 applied
      """

  @cli-apply-apply-1.15
  Scenario: gg apply tells the generate skill which removed items to remove the code of
    Given a file "src/three.ts" containing:
      """
      // spec: a-1.3
      """
    And a fake model that in turn:
      | says | done |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1 --applied"
    And I run "gg state add specs/a.md 1.2 --applied"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 three
      """
    And I run "gg state add specs/a.md 1.3 --applied"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    And I run "gg apply"
    Then the model was asked to follow the skill "generate"
    And the model was asked to remove the code of the removed items:
      | a-1.3 | specs/a.md | 1.3 |

  @cli-apply-apply-1.15
  Scenario: once the code of a removed item is removed, gg apply removes it from the lockfile
    Given a file "src/three.ts" containing:
      """
      // spec: a-1.3
      """
    And a fake model that in turn:
      | runs | rm src/three.ts |
      | says | done |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1 --applied"
    And I run "gg state add specs/a.md 1.2 --applied"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 three
      """
    And I run "gg state add specs/a.md 1.3 --applied"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    And I run "gg apply"
    Then the exit code is 0
    And the file "src/three.ts" does not exist
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |
    When I run "gg state ls --all"
    Then stdout does not mention "1.3"

  @cli-apply-apply-1.15
  Scenario: gg apply fails, leaving the item removed, while src still references a removed item
    Given a file "src/three.ts" containing:
      """
      // spec: a-1.3
      """
    And a fake model that in turn:
      | says | done |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1 --applied"
    And I run "gg state add specs/a.md 1.2 --applied"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.3 three
      """
    And I run "gg state add specs/a.md 1.3 --applied"
    And the file "specs/a.md" is changed to:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """
    And I run "gg apply"
    Then the exit code is 1
    And stderr mentions "a-1.3"
    When I run "gg state ls"
    Then stdout mentions "specs/a.md:1.3  removed"

  @cli-apply-apply-1.16
  Scenario: gg apply fails when src references a spec item that is neither in the specs nor removed in the lockfile
    Given a file "src/ghost.ts" containing:
      """
      // spec: a-9.9
      """
    And a fake model that in turn:
      | says | done |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 1
    And stderr mentions "a-9.9"
    And stderr mentions "src/ghost.ts"
    When I run "gg state ls"
    Then stdout mentions "0 modified, 0 added, 2 planned, 0 removed, 0 applied"

  @cli-apply-apply-1.16
  Scenario: gg apply succeeds when src references only spec items in the specs
    Given a file "src/one.ts" containing:
      """
      // spec: a-1.1, a-1.2
      """
    And a fake model that in turn:
      | says | done |
      | says | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    And I run "gg apply"
    Then the exit code is 0

  @cli-apply-apply-1.10.12
  Scenario: the generate skill has evals and bdds run against stubbed endpoints, never real ones
    Then the skill "generate" mentions "evals and bdds run against stubbed endpoints, never real ones"

  @cli-apply-apply-1.10.12
  Scenario: gg's own evals think with a stubbed model, never a real one
    Then the eval harness mentions "stubModel"
    And the eval harness does not mention "api.anthropic.com"

  @cli-apply-apply-1.10.13
  Scenario: the generate skill has src and unit tests reference the spec items they implement
    Then the skill "generate" mentions "src and unit tests that implement a spec item reference it in a comment by the id its bdd uses, e.g. `spec: cli-plan-plan-1.21`"

  @cli-apply-apply-1.10.13 @cli-apply-apply-1.16
  Scenario: gg's own src references only spec items its specs have
    Then every spec item the project's src references is in the project's specs

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.14
  Scenario: the generate skill runs the unit tests, bdds and evals only through gg test
    Then the skill "generate" mentions "unit tests, bdds and evals run only through `gg test`"

  @cli-apply-apply-1.10 @cli-apply-apply-1.10.14
  Scenario: the project runs its unit tests, bdds and evals only through gg test
    Then the project runs its unit tests, bdds and evals only through "gg test"

  @cli-apply-apply-2.10
  Scenario: the evals have an eval of a standalone gg plan then gg apply
    Then the eval harness has the eval "cli-apply-apply-2.10" "after a standalone `gg plan` then `gg apply`, the planned spec is generated and `gg state ls` lists nothing"
    And the eval harness runs gg with the arguments "plan"
    And the eval harness runs gg with the arguments "apply"

  @cli-apply-apply-2.11
  Scenario: the evals have an eval of applying a project after deleting one spec item
    Then the eval harness has the eval "cli-apply-apply-2.11" "applies a project, deletes one spec item, applies again, and no file references that item and `gg state ls --all` no longer lists it"
    And the eval harness runs gg with the arguments "state ls --all"

  @cli-apply-apply-2.12
  Scenario: the evals have an eval of applying a project after deleting a whole spec file
    Then the eval harness has the eval "cli-apply-apply-2.12" "applies a project, deletes a whole spec file, applies again, and no file references any of its items and `gg state ls --all` no longer lists them"
    And the eval harness runs gg with the arguments "state ls --all"

  @cli-apply-apply-2.10 @cli-apply-apply-2.11 @cli-apply-apply-2.12
  Scenario Outline: the eval <id> passes with the gg under test
    Then the eval harness's eval "<id>" passes with the gg under test

    Examples:
      | id                   |
      | cli-apply-apply-2.10 |
      | cli-apply-apply-2.11 |
      | cli-apply-apply-2.12 |

  @cli-apply-apply-2.10 @cli-apply-apply-2.11 @cli-apply-apply-2.12
  Scenario Outline: the eval <id> fails with a gg that does nothing
    Then the eval harness's eval "<id>" fails with a gg that does nothing

    Examples:
      | id                   |
      | cli-apply-apply-2.10 |
      | cli-apply-apply-2.11 |
      | cli-apply-apply-2.12 |

  @cli-apply-apply-1.17
  Scenario: gg apply, run interactively, once done asks on stderr for a key and waits for one
    Given gg runs interactively in a terminal that is not herdr-app's
    And a fake model that replies in turn:
      | [] |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I start "gg apply"
    Then gg asks on stderr "press any key to continue" and waits for a key
    When I press "x"
    Then gg exits with code 0
    And stdout mentions "Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations."

  @cli-apply-apply-1.17
  Scenario: gg apply, run interactively, asks for a key and waits for one once it has failed
    Given gg runs interactively in a terminal that is not herdr-app's
    And a fake model that fails with "boom"
    When I start "gg apply"
    Then gg asks on stderr "press any key to continue" and waits for a key
    When I press "x"
    Then gg exits with code 1

  @cli-apply-apply-1.17
  Scenario: gg apply, run interactively in a herdr-app terminal, asks for a key and waits for one
    Given gg runs interactively in a herdr-app terminal
    And a fake model that replies in turn:
      | [] |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I start "gg apply"
    Then gg asks on stderr "press any key to continue" and waits for a key
    When I press "x"
    Then gg exits with code 0

  @cli-apply-apply-1.18
  Scenario: once a key is pressed gg apply ends the prompt's line and exits with apply's exit code
    Given gg runs interactively in a terminal that is not herdr-app's
    And a fake model that replies in turn:
      | [] |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I start "gg apply"
    Then gg asks on stderr "press any key to continue" and waits for a key
    When I press "x"
    Then gg exits with code 0
    And stderr mentions "press any key to continue"
    And stderr ends the line it ends with

  @cli-apply-apply-1.18
  Scenario: once a key is pressed gg apply exits with apply's exit code when apply failed
    Given gg runs interactively in a terminal that is not herdr-app's
    And a fake model that fails with "boom"
    When I start "gg apply"
    Then gg asks on stderr "press any key to continue" and waits for a key
    When I press "x"
    Then gg exits with code 1
    And stderr ends the line it ends with

  @cli-apply-apply-1.18
  Scenario: ctrl+c counts as a key, and gg apply ends the prompt's line and exits with apply's exit code
    Given gg runs interactively in a terminal that is not herdr-app's
    And a fake model that replies in turn:
      | [] |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I start "gg apply"
    Then gg asks on stderr "press any key to continue" and waits for a key
    When I press "\x03"
    Then gg exits with code 0
    And stderr ends the line it ends with

  @cli-apply-apply-1.18
  Scenario: ctrl+c, pressed once gg apply has failed, exits with apply's exit code
    Given gg runs interactively in a terminal that is not herdr-app's
    And a fake model that fails with "boom"
    When I start "gg apply"
    Then gg asks on stderr "press any key to continue" and waits for a key
    When I press "\x03"
    Then gg exits with code 1

  @cli-apply-apply-1.19
  Scenario: gg apply, not run in a terminal, exits without waiting for a key
    Given a fake model that replies in turn:
      | [] |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply"
    Then the exit code is 0
    And stderr does not mention "press any key"

  @cli-apply-apply-1.19
  Scenario: gg apply, not run interactively, exits with its exit code without waiting for a key once it has failed
    Given a fake model that fails with "boom"
    When I run "gg apply"
    Then the exit code is 1
    And stderr does not mention "press any key"

  @cli-apply-apply-1.19
  Scenario: gg apply, run in a terminal but not interactively, exits without waiting for a key
    Given gg runs in a terminal that is not herdr-app's
    And a fake model that replies in turn:
      | [] |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply"
    Then the exit code is 0
    And stderr does not mention "press any key"

  @cli-apply-apply-1.19
  Scenario: gg apply, run in a herdr-app terminal but not interactively, exits without waiting for a key
    Given gg runs in a herdr-app terminal
    And a fake model that replies in turn:
      | [] |
      | done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply"
    Then the exit code is 0
    And stderr does not mention "press any key"

  @cli-apply-apply-2.13
  Scenario: the evals have an eval of gg apply, run interactively, asking for a key once it has finished
    Then the eval harness has the eval "cli-apply-apply-2.13" "runs `gg apply` interactively and, once apply has finished, gg prints `press any key to continue` and waits for a key"
    And the eval harness runs gg with the arguments "apply"

  @cli-apply-apply-2.14
  Scenario: the evals have an eval pressing a key and gg exiting with apply's exit code
    Then the eval harness has the eval "cli-apply-apply-2.14" "presses a key and gg exits with apply's exit code, the shell is back in the foreground"
    And the eval harness runs gg with the arguments "apply"

  @cli-apply-apply-2.15
  Scenario: the evals have an eval of gg apply with stdout piped never waiting for a key
    Then the eval harness has the eval "cli-apply-apply-2.15" "runs `gg apply` with stdout piped and gg exits with its exit code without waiting for a key"
    And the eval harness runs gg with the arguments "apply"

  @cli-apply-apply-2.13 @cli-apply-apply-2.14 @cli-apply-apply-2.15
  Scenario Outline: the eval <id> passes with the gg under test
    Then the eval harness's eval "<id>" passes with the gg under test

    Examples:
      | id                   |
      | cli-apply-apply-2.13 |
      | cli-apply-apply-2.14 |
      | cli-apply-apply-2.15 |

  @cli-apply-apply-2.13 @cli-apply-apply-2.14 @cli-apply-apply-2.15
  Scenario Outline: the eval <id> fails with a gg that does nothing
    Then the eval harness's eval "<id>" fails with a gg that does nothing

    Examples:
      | id                   |
      | cli-apply-apply-2.13 |
      | cli-apply-apply-2.14 |
      | cli-apply-apply-2.15 |
