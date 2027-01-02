Feature: add

  `gg state add` has a stub model check a spec item, then adds it to the lockfile.

  Background:
    Given a gg project with the spec "specs/demo/demo.md"
    And the file "specs/other/other.md" containing:
      """
      # other

      another feature

      ## 1. requirements
      - 1.1 greets the user in english
      """
    And the items of "specs/other/other.md" are applied

  @cli-state-add-add-1.1 @cli-state-add-add-1.1.1 @stubbed
  Scenario: gg state add has the item checked against the existing specs for contradictions
    Given the stub model replies to prompts containing "says hello":
      """
      failed: contradicts specs/other/other.md 1.1, which greets in english
      """
    When I run "gg state add specs/demo/demo.md 1.1"
    Then the command fails
    And a prompt to the stub model contains both "says hello" and "greets the user in english"
    And the output contains "contradicts specs/other/other.md 1.1"
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as added

  @cli-state-add-add-1.1 @cli-state-add-add-1.1.2 @stubbed
  Scenario: gg state add has the item checked against the existing specs for overlaps
    Given the stub model replies to prompts containing "says hello":
      """
      failed: overlaps with specs/other/other.md 1.1: both greet the user
      """
    When I run "gg state add specs/demo/demo.md 1.1"
    Then the command fails
    And a prompt to the stub model contains both "says hello" and "greets the user in english"
    And the output contains "overlaps with specs/other/other.md 1.1"
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as added

  @cli-state-add-add-1.1 @cli-state-add-add-1.1.3 @stubbed
  Scenario: gg state add rejects an item not worded in as few words as possible
    Given the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. requirements
      - 1.1 it is the case that the app will at all times say the word hello

      ## 2. evals
      - 2.1 says hello when asked
      """
    And the stub model replies to prompts containing "at all times say the word hello":
      """
      failed: could be worded in fewer words
      """
    When I run "gg state add specs/demo/demo.md 1.1"
    Then the command fails
    And the output contains "could be worded in fewer words"
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as added

  @cli-state-add-add-1.1 @cli-state-add-add-1.1.4
  Scenario: gg state add rejects a misnumbered item
    Given the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. requirements
      - 1.1 says hello
      - 1.3 says goodbye

      ## 2. evals
      - 2.1 says hello when asked
      """
    When I run "gg state add specs/demo/demo.md 1.3"
    Then the command fails
    And the output contains "1.3"
    And gg state ls --all lists "specs/demo/demo.md" "1.3" as added

  @cli-state-add-add-1.1 @cli-state-add-add-1.1.5 @stubbed
  Scenario: gg state add rejects an item with more than one requirement
    Given the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. requirements
      - 1.1 says hello and counts to ten

      ## 2. evals
      - 2.1 says hello when asked
      """
    And the stub model replies to prompts containing "says hello and counts to ten":
      """
      failed: holds two requirements: saying hello and counting to ten
      """
    When I run "gg state add specs/demo/demo.md 1.1"
    Then the command fails
    And the output contains "holds two requirements"
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as added

  @cli-state-add-add-1.2
  Scenario: gg state add adds an accepted item to the lockfile as planned
    When I run "gg state add specs/demo/demo.md 1.1"
    Then the command succeeds
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as planned
    And specs.lock has an entry for "specs/demo/demo.md" "1.1" under "demo > 1. requirements"

  @cli-state-add-add-1.3 @stubbed
  Scenario: gg state add gives the reason when it rejects an item
    Given the stub model replies to prompts containing "says hello":
      """
      failed: overlaps with specs/other/other.md 1.1: both greet the user
      """
    When I run "gg state add specs/demo/demo.md 1.1"
    Then the command fails
    And the output contains "overlaps with specs/other/other.md 1.1: both greet the user"

  @cli-state-add-add-1.4 @stubbed
  Scenario: gg state add suggests the smallest change that would pass
    Given the stub model replies to prompts containing "says hello":
      """
      failed: overlaps with specs/other/other.md 1.1: both greet the user
      suggestion: remove specs/demo/demo.md 1.1, as specs/other/other.md 1.1 already greets
      """
    When I run "gg state add specs/demo/demo.md 1.1"
    Then the command fails
    And the output contains "remove specs/demo/demo.md 1.1, as specs/other/other.md 1.1 already greets"

  @cli-state-add-add-1.4
  Scenario: gg state add suggests a fix for a misnumbered item
    Given the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. requirements
      - 1.1 says hello
      - 1.3 says goodbye

      ## 2. evals
      - 2.1 says hello when asked
      """
    When I run "gg state add specs/demo/demo.md 1.3"
    Then the command fails
    And the output contains "1.2"

  @cli-state-add-add-3.1 @cli-state-add-add-3.1.1
  Scenario: gg state add --path picks the item under the named headings and parent items
    Given the file "specs/nest/nest.md" containing:
      """
      # nest

      a feature with nested items

      ## 1. requirements
      - 1.1 says hello
        - 1.1.1 in english
      """
    When I run "gg state add specs/nest/nest.md 1.1.1 --path 'nest > 1. requirements > 1.1'"
    Then the command succeeds
    And specs.lock has an entry for "specs/nest/nest.md" "1.1.1" under "nest > 1. requirements > 1.1"
    And gg state ls --all lists "specs/nest/nest.md" "1.1.1" as planned
    And gg state ls --all lists "specs/nest/nest.md" "1.1" as added

  @cli-state-add-add-3.2 @cli-state-add-add-3.2.1
  Scenario: gg state add --applied marks the item applied instead of planned
    When I run "gg state add specs/demo/demo.md 1.1 --applied"
    Then the command succeeds
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as applied
