Feature: gg scaffold feature

  @cli-scaffold-feature-feature-1.1
  Scenario: gg scaffold feature is a command of gg scaffold
    When I run "gg scaffold"
    Then the exit code is 2
    And stdout is empty
    And stderr mentions "feature"

  @cli-scaffold-feature-feature-1.1
  Scenario: gg scaffold feature creates a document in ./specs/<arg>/<arg>.md
    Given a new temporary directory that I navigate into
    When I run "gg scaffold feature my-new-feature"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the project directory holds only the file "specs/my-new-feature/my-new-feature.md"

  @cli-scaffold-feature-feature-1.1
  Scenario: gg scaffold feature creates the document in the directory its argument names, named after the argument's last part
    Given a new temporary directory that I navigate into
    When I run "gg scaffold feature gg/my-new-feature"
    Then the exit code is 0
    And the project directory holds only the file "specs/gg/my-new-feature/my-new-feature.md"

  @cli-scaffold-feature-feature-1.1
  Scenario: gg scaffold feature leaves a document that is already there as it is
    Given a file "specs/my-new-feature/my-new-feature.md" containing:
      """
      # mine
      - 1.1 mine
      """
    When I run "gg scaffold feature my-new-feature"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/my-new-feature/my-new-feature.md already exists"
    And the file "specs/my-new-feature/my-new-feature.md" contains:
      """
      # mine
      - 1.1 mine
      """

  @cli-scaffold-feature-feature-1.1
  Scenario: gg scaffold feature takes any name as the document to create, even that of a command
    Given a new temporary directory that I navigate into
    When I run "gg scaffold feature feature"
    Then the exit code is 0
    And the project directory holds only the file "specs/feature/feature.md"

  @cli-scaffold-feature-feature-1.1
  Scenario: gg scaffold feature refuses a name that would put the document outside the specs
    Given a new temporary directory that I navigate into
    When I run "gg scaffold feature ../outside"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "is not a name to scaffold"
    And the project directory is empty

  @cli-scaffold-feature-feature-1.1
  Scenario: gg scaffold feature needs the name of the document to create
    Given a new temporary directory that I navigate into
    When I run "gg scaffold feature"
    Then the exit code is 2
    And stdout is empty
    And the project directory is empty

  @cli-scaffold-feature-feature-1.2
  Scenario: the feature document is the template ./feature.tpl, with <arg> as the feature's name
    Given a new temporary directory that I navigate into
    When I run "gg scaffold feature my-new-feature"
    Then the exit code is 0
    And the file "specs/my-new-feature/my-new-feature.md" is the template "specs/cli/scaffold/feature/feature.tpl" with "<arg>" as "my-new-feature"

  @cli-scaffold-feature-feature-1.2
  Scenario: the feature document holds the sections of the template
    Given a new temporary directory that I navigate into
    When I run "gg scaffold feature my-new-feature"
    Then the exit code is 0
    And the file "specs/my-new-feature/my-new-feature.md" contains:
      """
      # my-new-feature

      brief summary of what my-new-feature does

      ## 1. requirements
      - 1.1 <does something>

      ## 2. evals
      - 2.1 checks that x happens

      ## 3. options
      - 3.1 something optional
      """

  @cli-scaffold-feature-feature-2.1
  Scenario: the evals have an eval scaffolding a hello-world feature
    Then the eval harness has the eval "cli-scaffold-feature-feature-2.1" "scaffolds a new hello-world feature and verifies `./specs/hello-world/hello-world.md` is created"
    And the eval harness runs gg with the arguments "scaffold feature hello-world"

  @cli-scaffold-feature-feature-2.1
  Scenario: the eval of gg scaffold feature passes with the gg under test
    Then the eval harness's eval "cli-scaffold-feature-feature-2.1" passes with the gg under test

  @cli-scaffold-feature-feature-2.1
  Scenario: the eval of gg scaffold feature fails with a gg that does not create the document
    Then the eval harness's eval "cli-scaffold-feature-feature-2.1" fails with a gg that does nothing
