Feature: state

  `gg state` manages spec state in the lockfile `./specs.lock`, as terraform state does.

  Background:
    Given a gg project with the spec "specs/demo/demo.md"

  @cli-state-state-1.1
  Scenario: gg state keeps its lockfile at ./specs.lock
    When I run "gg state add specs/demo/demo.md 1.1"
    Then the command succeeds
    And the file "specs.lock" exists

  @cli-state-state-1.2
  Scenario: the lockfile matches the schema in ./schema.json.tpl
    Given the items of "specs/demo/demo.md" are planned
    And the item "1.1" of "specs/demo/demo.md" is applied
    Then specs.lock matches the schema in gg's "specs/cli/state/schema.json.tpl"

  @cli-state-state-1.3
  Scenario: items with the same number in different spec files are different items
    Given the file "specs/other/other.md" containing:
      """
      # other

      another feature

      ## 1. requirements
      - 1.1 says goodbye
      """
    And the item "1.1" of "specs/demo/demo.md" is planned
    Then gg state ls --all lists "specs/demo/demo.md" "1.1" as planned
    And gg state ls --all lists "specs/other/other.md" "1.1" as added

  @cli-state-state-1.3
  Scenario: items with the same number under different headings of one file are different items
    Given the items of "specs/demo/demo.md" are planned
    And the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. needs
      - 1.1 says hello

      ## 2. evals
      - 2.1 says hello when asked
      """
    When I run "gg state add specs/demo/demo.md 1.1 --path 'demo > 1. needs'"
    Then the command succeeds
    And specs.lock has an entry for "specs/demo/demo.md" "1.1" under "demo > 1. needs"
    And specs.lock has an entry for "specs/demo/demo.md" "1.1" under "demo > 1. requirements"
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as planned
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as removed

  @cli-state-state-1.4
  Scenario: gg state add changes only the one item it identifies
    Given the items of "specs/demo/demo.md" are planned
    And the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. requirements
      - 1.1 says hello loudly
      - 1.2 says goodbye

      ## 2. evals
      - 2.1 says hello loudly when asked
      """
    And I note the content of "specs.lock"
    When I run "gg state add specs/demo/demo.md 1.2"
    Then the command succeeds
    And specs.lock differs from before only in the entry for "specs/demo/demo.md" "1.2" under "demo > 1. requirements"

  @cli-state-state-1.4
  Scenario: gg state rm changes only the one item it identifies
    Given the items of "specs/demo/demo.md" are planned
    And I note the content of "specs.lock"
    When I run "gg state rm specs/demo/demo.md 2.1"
    Then the command succeeds
    And specs.lock differs from before only in the entry for "specs/demo/demo.md" "2.1" under "demo > 2. evals"

  @cli-state-state-1.5
  Scenario: an item not in the lockfile is added
    Then gg state ls --all lists "specs/demo/demo.md" "1.1" as added

  @cli-state-state-1.5
  Scenario: an item that passed plan is planned
    Given the item "1.1" of "specs/demo/demo.md" is planned
    Then gg state ls --all lists "specs/demo/demo.md" "1.1" as planned

  @cli-state-state-1.5
  Scenario: an item implemented in code is applied
    Given the item "1.1" of "specs/demo/demo.md" is applied
    Then gg state ls --all lists "specs/demo/demo.md" "1.1" as applied

  @cli-state-state-1.5
  Scenario: an item that differs from the lockfile is modified
    Given the item "1.1" of "specs/demo/demo.md" is applied
    And the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. requirements
      - 1.1 says hello loudly

      ## 2. evals
      - 2.1 says hello when asked
      """
    Then gg state ls --all lists "specs/demo/demo.md" "1.1" as modified

  @cli-state-state-1.5
  Scenario: an item in the lockfile but gone from the specs is removed
    Given the items of "specs/demo/demo.md" are applied
    And the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. requirements
      - 1.1 says hello

      ## 2. evals
      """
    Then gg state ls --all lists "specs/demo/demo.md" "2.1" as removed

  @cli-state-state-1.5
  Scenario: each item is in only one state
    Given the item "1.1" of "specs/demo/demo.md" is planned
    And the item "1.1" of "specs/demo/demo.md" is applied
    When I run "gg state ls --all"
    Then the output has exactly one line matching "^specs/demo/demo.md\s+1\.1\s"
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as applied
