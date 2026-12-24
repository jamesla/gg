Feature: claude e2e skill

  @claude-e2e-1.1
  Scenario: the e2e skill runs the steps of the runthrough in order
    Then the project has a claude skill called "e2e"
    And the claude skill "e2e" has the step "Create a temporary directory" before the step "Initialise gg"
    And the claude skill "e2e" has the step "Initialise gg" before the step "Add a feature"
    And the claude skill "e2e" has the step "Add a feature" before the step "Write the specs"
    And the claude skill "e2e" has the step "Write the specs" before the step "Lint the specs"
    And the claude skill "e2e" has the step "Lint the specs" before the step "Generate the app"

  @claude-e2e-1.1
  Scenario: the e2e skill names the command of each step
    Then the claude skill "e2e" mentions "`mktemp -d`"
    And the claude skill "e2e" mentions "Run `gg init`"
    And the claude skill "e2e" mentions "Run `gg scaffold feature my-new-feature`"
    And the claude skill "e2e" mentions "hello world"
    And the claude skill "e2e" mentions "Run `gg lint --fix` and resolve"
    And the claude skill "e2e" mentions "Run `gg generate` and ensure it is successful"

  @claude-e2e-1.1
  Scenario: the steps of the e2e skill create a hello world app with gg
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    When I run "gg scaffold feature my-new-feature"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the file "specs/my-new-feature.md" contains:
      """
      # my-new-feature

      brief summary of what my-new-feature does

      ## 1. requirements
      - 1.1 <does something>
      - 1.2 <does something else>
      """
    When the file "specs/my-new-feature.md" is changed to:
      """
      # my-new-feature

      ## 1. requirements
      - 1.1 running the app prints out "hello world"
      """
    And claude's lint output will be:
      """
      [{"specFile": "specs/my-new-feature.md", "specNumber": "1.1", "suggestedFix": "- 1.1 running the app prints \"hello world\""}]
      """
    And I run "gg lint --fix" and press "y"
    Then the exit code is 0
    And I was prompted with "Accept? (y/n)" 1 times
    And stdout mentions "Lint: 1 changed, 0 rejected"
    And the file "specs/my-new-feature.md" contains:
      """
      # my-new-feature

      ## 1. requirements
      - 1.1 running the app prints "hello world"
      """
    When I run "gg state show"
    Then stdout mentions "0 modified, 0 added"
    When claude will in turn:
      | says | specs/my-new-feature.md 1.1 is new, so I'll add its scenario and then the src.      |
      | says | Generate: success. 2 specs generated, 6 files changed, 5 scenarios passed, 0 failed, 1 iterations. |
    And I run "gg generate"
    Then the exit code is 0
    And stderr is empty
    And stdout mentions "Generate: success."

  @claude-e2e-2.1
  Scenario: the e2e skill checks the gg generate output against its format
    Then the claude skill "e2e" mentions "only `⏺`-prefixed progress lines, then the summary line"
    And the claude skill "e2e" mentions "The step fails when the output holds any other line"

  @claude-e2e-2.1
  Scenario: the gg generate output of the runthrough is only progress lines, then the summary line
    Given a new temporary directory that I navigate into
    When I run "gg init"
    And I run "gg scaffold feature my-new-feature"
    And the file "specs/my-new-feature.md" is changed to:
      """
      # my-new-feature

      ## 1. requirements
      - 1.1 running the app prints "hello world"
      """
    And claude's lint output will be:
      """
      []
      """
    And I run "gg lint --fix"
    Then the exit code is 0
    When claude will in turn:
      | says  | specs/my-new-feature.md 1.1 is new, so I'll add its scenario and then the src.                     |
      | calls | Write                                                                                              |
      | runs  | nix develop -c cargo test                                                                          |
      | says  | The scenario passes, so the generated src matches the specs.                                       |
      | runs  | make build                                                                                         |
      | says  | Generate: success. 2 specs generated, 6 files changed, 5 scenarios passed, 0 failed, 1 iterations. |
    And I run "gg generate"
    Then the exit code is 0
    And stderr is empty
    And stdout is:
      """
      ⏺ specs/my-new-feature.md 1.1 is new, so I'll add its scenario and then the src.
      ⏺ The scenario passes, so the generated src matches the specs.

      Generate: success. 2 specs generated, 6 files changed, 5 scenarios passed, 0 failed, 1 iterations.
      """
