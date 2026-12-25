Feature: gg scaffold

  @gg-scaffold-1.1
  Scenario: gg scaffold creates the document of a new feature in the specs
    Given a new temporary directory that I navigate into
    When I run "gg scaffold my-new-feature"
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

  @gg-scaffold-1.1
  Scenario: gg scaffold leaves a document that is already there as it is
    Given a file "specs/my-new-feature.md" containing:
      """
      # mine
      - 1.1 mine
      """
    When I run "gg scaffold my-new-feature"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/my-new-feature.md already exists"
    And the file "specs/my-new-feature.md" contains:
      """
      # mine
      - 1.1 mine
      """

  @gg-scaffold-1.1
  Scenario: gg scaffold takes any name as the document to create, even that of a command
    Given a new temporary directory that I navigate into
    When I run "gg scaffold feature"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the file "specs/feature.md" contains:
      """
      # feature

      brief summary of what feature does

      ## 1. requirements
      - 1.1 <does something>
      - 1.2 <does something else>
      """

  @gg-scaffold-1.1
  Scenario: gg scaffold needs the name of the document to create
    Given a new temporary directory that I navigate into
    When I run "gg scaffold"
    Then the exit code is 2
    And stdout is empty
