Feature: feature

  `gg scaffold feature <arg>` scaffolds a new feature spec.

  Background:
    Given a gg project

  @cli-scaffold-feature-feature-1.1
  Scenario: gg scaffold feature creates ./specs/<arg>/<arg>.md
    When I run "gg scaffold feature hello-world"
    Then the command succeeds
    And the file "specs/hello-world/hello-world.md" exists

  @cli-scaffold-feature-feature-1.2
  Scenario: the scaffolded feature uses the template in ./feature.tpl
    When I run "gg scaffold feature hello-world"
    Then the command succeeds
    And the file "specs/hello-world/hello-world.md" has the content of gg's "specs/cli/scaffold/feature/feature.tpl" with "<arg>" as "hello-world"
