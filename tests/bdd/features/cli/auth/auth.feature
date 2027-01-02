Feature: auth

  `gg auth` authenticates the pi sdk to an inference provider, here a stub of
  Anthropic's oauth backend.

  Background:
    Given a gg project

  @cli-auth-auth-1.1 @stubbed
  Scenario: gg auth signs in to an anthropic subscription plan
    When I sign in with "gg auth" against the stub oauth backend
    Then the command succeeds
    And gg showed an authorize URL on "claude.ai"
    And the stub oauth backend exchanged the pasted code for a token

  @cli-auth-auth-1.2 @stubbed
  Scenario: gg auth stores the credentials readable only by the user
    When I sign in with "gg auth" against the stub oauth backend
    Then the command succeeds
    And the credentials are stored readable only by the user
    And no file in the project holds the credentials
    And the output does not show the credentials
