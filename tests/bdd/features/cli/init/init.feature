Feature: init

  `gg init` initialises a new gg project.

  @cli-init-init-1.1
  Scenario: gg init creates ./specs/specs.md from ./specs.md.tpl
    Given a git repository without a .gg.yaml
    When I run "gg init"
    Then the command succeeds
    And the file "specs/specs.md" has the content of gg's "specs/cli/init/specs.md.tpl"

  @cli-init-init-1.2
  Scenario: gg init scaffolds a board feature when ./specs has no features
    Given a git repository without a .gg.yaml
    When I run "gg init"
    Then the command succeeds
    And the file "specs/board/board.md" exists
    And the file "specs/board/board.md" contains "# board"
    And the file "specs/board/board.md" contains "## 1. requirements"
    And the file "specs/board/board.md" contains "card"

  @cli-init-init-1.2
  Scenario: gg init scaffolds no board feature when ./specs already has a feature
    Given a git repository without a .gg.yaml
    And the file "specs/todo/todo.md" containing:
      """
      # todo

      a todo list

      ## 1. requirements
      - 1.1 lists todos
      """
    When I run "gg init"
    Then the command succeeds
    And the file "specs/board/board.md" does not exist

  @cli-init-init-1.3
  Scenario: gg init keeps the components that already exist
    Given a git repository without a .gg.yaml
    And the file "specs/specs.md" containing:
      """
      # specs

      ## 1. requirements
      - 1.1 written in go
      """
    And the file ".gg.yaml" containing:
      """
      # my own config
      parallel: 3
      """
    And I note the content of "specs/specs.md"
    And I note the content of ".gg.yaml"
    When I run "gg init"
    Then the command succeeds
    And the file "specs/specs.md" is unchanged
    And the file ".gg.yaml" is unchanged
    And the file "CLAUDE.md" exists

  @cli-init-init-1.3
  Scenario: gg init run twice changes nothing the second time
    Given a git repository without a .gg.yaml
    When I run "gg init"
    And I note the content of "specs/specs.md"
    And I note the content of ".gg.yaml"
    And I note the content of "CLAUDE.md"
    And I note the content of "specs/board/board.md"
    And I run "gg init"
    Then the command succeeds
    And the file "specs/specs.md" is unchanged
    And the file ".gg.yaml" is unchanged
    And the file "CLAUDE.md" is unchanged
    And the file "specs/board/board.md" is unchanged

  @cli-init-init-1.4
  Scenario: gg init creates ./CLAUDE.md from ./CLAUDE.md.tpl
    Given a git repository without a .gg.yaml
    When I run "gg init"
    Then the command succeeds
    And the file "CLAUDE.md" has the content of gg's "specs/cli/init/CLAUDE.md.tpl"

  @cli-init-init-1.5
  Scenario: gg init refuses to run outside a git repository
    Given a directory that is not a git repository
    When I run "gg init"
    Then the command fails
    And the output contains "git"
    And the file ".gg.yaml" does not exist
    And the file "specs/specs.md" does not exist
    And the file "CLAUDE.md" does not exist
