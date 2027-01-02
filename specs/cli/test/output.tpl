$ gg test

⏺ unit   running
⏺ unit   failed  <n> passed, <n> failed (<n>s)
  ⎿ <test name>
    <error message>
  ⎿ <test name>
    <error message>
⏺ bdd    running <n> features
⏺ bdd    tests/bdd/features/gg/plan.feature passed (<n>s)
⏺ bdd    tests/bdd/features/gg/lint.feature failed (<n>s)
  ⎿ <scenario name>
    <failed step>
    <error message>
⏺ bdd    tests/bdd/features/gg/state.feature failed (<n>s)
  ⎿ <scenario name>
    <failed step>
    <error message>
  ⎿ <scenario name>
    <failed step>
    <error message>
⏺ bdd    failed  <n> passed, <n> failed (<n>s)
⏺ evals  running <n> evals
⏺ evals  cli-test-test-1.1 <eval description> passed (<n>s, <n> tokens)
⏺ evals  cli-test-test-2.1 <eval description> failed (<n>s, <n> tokens)
  ⎿ <why it failed>
⏺ evals  failed  <n> passed, <n> failed (<n>s)

suite  result  passed  failed
unit   failed  <n>     <n>
bdd    failed  <n>     <n>
evals  failed  <n>     <n>

  # unit
  - <test name>
  - <test name>

  # bdd
  - tests/bdd/features/gg/lint.feature: <scenario name>
  - tests/bdd/features/gg/state.feature: <scenario name>
  - tests/bdd/features/gg/state.feature: <scenario name>

  # evals
  - cli-test-test-2.1 <eval description>
    why: <reason>

Warning: stubbed, may not be representative of the real endpoint.

  # bdd
  - tests/bdd/features/gg/plan.feature: <scenario name>

  # evals
  - cli-test-test-1.1 <eval description>

Test: failure. 0 of 3 suites passed, <n> tests passed, <n> failed.
