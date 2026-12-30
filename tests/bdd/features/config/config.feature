Feature: config

  @config-config-1.1
  Scenario: gg init creates the config .gg.yaml at the project root
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the file ".gg.yaml" mentions "model:"

  @config-config-1.1 @config-config-3.1
  Scenario: gg reads the config .gg.yaml at the project root
    Given a file ".gg.yaml" containing:
      """
      model: nope/nope
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate" with "GG_MODEL" set to ""
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "the model nope/nope is not one pi knows"
    And the model was not asked

  @config-config-1.2
  Scenario: gg runs with the config gg init creates, as it is
    Given a new temporary directory that I navigate into
    When I run "gg init"
    And I run "gg state ls"
    Then the exit code is 0
    And stderr is empty

  @config-config-1.3
  Scenario: the config gg init creates sets nothing but the model
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the file ".gg.yaml" sets only the keys:
      | model |

  @config-config-1.4
  Scenario: the config gg init creates has comments that tell a user how to get started
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the comments of the file ".gg.yaml" mention "gg auth"
    And the comments of the file ".gg.yaml" mention "gg apply"

  @config-config-2.1
  Scenario: the evals have an eval checking the config is there and its values are read in
    Then the eval harness has the eval "config-config-2.1" "checks the config is there and the values are being read in"

  @config-config-2.1
  Scenario: the eval of the config passes with the gg under test
    Then the eval harness's eval "config-config-2.1" passes with the gg under test

  @config-config-2.1
  Scenario: the eval of the config fails with a gg that does nothing
    Then the eval harness's eval "config-config-2.1" fails with a gg that does nothing

  @config-config-3.1
  Scenario: the model of the config is the one gg's agent thinks with
    Given a file ".gg.yaml" containing:
      """
      model: fake/fake
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate" with "GG_MODEL" set to ""
    Then the exit code is 0
    And stdout is "⏺ done"
    And the model was asked 1 time

  @config-config-3.1
  Scenario: the model of the environment wins over the model of the config
    Given a file ".gg.yaml" containing:
      """
      model: fake/fake
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate" with "GG_MODEL" set to "nope/nope"
    Then the exit code is 1
    And stderr mentions "the model nope/nope is not one pi knows"
    And the model was not asked

  @config-config-3.2
  Scenario: the thinking level of the config is how hard gg's agent thinks
    Given a file ".gg.yaml" containing:
      """
      thinking: low
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate"
    Then the exit code is 0
    And stdout is "⏺ done"
    And the model was asked to think with a budget of 2048 tokens

  @config-config-3.2
  Scenario: the thinking level of the config can turn the thinking of gg's agent off
    Given a file ".gg.yaml" containing:
      """
      thinking: off
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate"
    Then the exit code is 0
    And the model was asked not to think

  @config-config-3.2
  Scenario: gg plan thinks as hard as the config says
    Given a file ".gg.yaml" containing:
      """
      thinking: off
      """
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And the model was asked not to think

  @config-config-3.2
  Scenario: gg refuses a thinking level that is not one pi knows
    Given a file ".gg.yaml" containing:
      """
      thinking: very
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "thinking is not one of off, minimal, low, medium, high, xhigh, max"
    And the model was not asked

  @config-config-3.2
  Scenario: the config gg init creates tells a user how to configure the thinking level
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the comments of the file ".gg.yaml" mention "thinking:"

  @config-config-3.3
  Scenario: the inference provider of the config is anthropic, which gg auth signs in to
    Given a file ".gg.yaml" containing:
      """
      provider: anthropic
      """
    And a new directory for pi's credentials
    When I run "gg auth"
    Then the exit code is 1
    And stdout mentions "Sign in to Anthropic (Claude Pro/Max):"
    And stderr is "gg: failed to authenticate: nothing was entered"

  @config-config-3.3
  Scenario Outline: gg <command> refuses an inference provider it does not support
    Given a file ".gg.yaml" containing:
      """
      provider: openai
      """
    And a new directory for pi's credentials
    And a fake model that in turn:
      | says | done |
    When I run "gg <command>"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "the inference provider openai is not supported: only anthropic (oauth) is"
    And no credentials are stored
    And the model was not asked

    Examples:
      | command  |
      | auth     |
      | generate |
      | plan     |

  @config-config-3.3
  Scenario: the config gg init creates tells a user how to configure the inference provider
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the comments of the file ".gg.yaml" mention "provider: anthropic"

  @config-config-3.4
  Scenario: the command the config sets to run one eval prompt is the one gg test runs each eval prompt with
    Given a project whose skill "greet" has the evals:
      | name           | spec | prompt    | assertion                    |
      | greets by name | 1.1  | greet Ann | The reply greets Ann by name |
    And the project's eval command runs the prompt "greet Ann" by replying "Hello Ann"
    And a fake model that grades each eval as:
      | greets by name | passed |
    When I run "gg test --evals"
    Then the exit code is 0
    And the project's eval command was run on the prompt "greet Ann"
    And stdout mentions "Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed."

  @config-config-3.4
  Scenario: gg test runs no eval prompt when the config sets no command to run one
    Given a project whose skill "greet" has the evals:
      | name           | spec | prompt    | assertion                    |
      | greets by name | 1.1  | greet Ann | The reply greets Ann by name |
    And a fake model that grades each eval as:
      | greets by name | passed |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions "evals  failed"
    And stdout mentions "Test: failure. 0 of 1 suites passed"

  @config-config-3.4
  Scenario: the config gg init creates tells a user how to configure the command that runs one eval prompt
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the comments of the file ".gg.yaml" mention "the command that runs one eval prompt"
