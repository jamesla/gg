Feature: evals

  The evals run the real model, so the bdds check the harness without running it.

  @evals-1.1 @evals-1.2 @evals-1.3 @evals-1.4 @evals-1.5 @evals-1.6 @evals-2.1
  Scenario: the eval harness runs the steps of the runthrough in order
    Then the eval harness has the step "Create a temporary directory" before the step "Initialise gg"
    And the eval harness has the step "Initialise gg" before the step "Add a feature"
    And the eval harness has the step "Add a feature" before the step "Write the specs"
    And the eval harness has the step "Write the specs" before the step "Lint the specs"
    And the eval harness has the step "Lint the specs" before the step "Generate the app"
    And the eval harness has the step "Generate the app" before the step "Check the generate output"

  @evals-1.1
  Scenario: the eval harness creates its tmp location via mktemp
    Then the eval harness runs "mktemp" with "-d"

  @evals-1.2
  Scenario: the eval harness initialises gg via gg init
    Then the eval harness runs gg with the arguments "init"

  @evals-1.3
  Scenario: the eval harness adds a feature via gg scaffold my-new-feature
    Then the eval harness runs gg with the arguments "scaffold my-new-feature"

  @evals-1.4
  Scenario: the eval harness writes the specs of a hello world app to the scaffolded file
    Then the eval harness writes to "specs/my-new-feature.md"
    And the eval harness mentions "- 1.1 running the app prints"

  @evals-1.5
  Scenario: the eval harness runs gg lint until it suggests no fixes
    Then the eval harness runs gg with the arguments "lint --fix"
    And the eval harness mentions "No fixes suggested."

  @evals-1.6
  Scenario: the eval harness runs gg generate and fails unless it succeeds
    Then the eval harness runs gg with the arguments "generate"
    And the eval harness mentions "exited with"

  @evals-1.7
  Scenario: the eval harness runs the built gg binary against the real model
    Then the eval harness runs the gg binary "result/bin/gg"
    And the eval harness does not mention "GG_MODEL"
    And the eval harness does not mention "PI_CODING_AGENT_DIR"
    And the eval harness does not mention "support/model"

  @evals-2.1
  Scenario: the eval harness accepts gg generate output that matches its spec
    Then the eval harness accepts as gg generate output:
      """
      ⏺ specs/my-new-feature.md 1.1 is new, so I'll add its scenario and then the src.
      ⏺ The scenario passes, so the generated src matches the specs.

      Generate: success. 2 specs generated, 6 files changed, 5 scenarios passed, 0 failed, 1 iterations.
      """

  @evals-2.1
  Scenario Outline: the eval harness rejects gg generate output that does not match its spec
    Then the eval harness rejects as gg generate output "<output>"

    Examples:
      | output                                                                                                         |
      | ⏺ done\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.    |
      | ⏺ done\nsome other line\n\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
      | ⏺ done\n\nGenerate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 1 iterations.  |
      | ⏺ done\n\nGenerate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.\n⏺ more |

  @evals-1.8
  Scenario: the eval harness shows a table of which evals of section 2 passed and failed
    Then the eval harness, when eval "2.1" fails and eval "2.2" passes, shows the table:
      """
      EVAL  RESULT  DESCRIPTION
      2.1   failed  verifies that generate output matches spec
      2.2   passed  the evals are a standalone harness in evals/, separate from the bdd suite
      """
    And the eval harness, when eval "2.1" passes and eval "2.2" passes, shows the table:
      """
      EVAL  RESULT  DESCRIPTION
      2.1   passed  verifies that generate output matches spec
      2.2   passed  the evals are a standalone harness in evals/, separate from the bdd suite
      """

  @evals-1.8
  Scenario: the eval harness shows its table of evals when it finishes
    Then the eval harness mentions "console.log(evalsTable("

  @evals-2.2
  Scenario: the evals are a standalone harness in evals/ and not part of the bdd suite
    Then the eval harness is a standalone program at "evals/e2e.ts"
    And no bdd of the project runs the eval harness
