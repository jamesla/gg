# config

creates a project .gg.yaml config

## 1. requirements
- 1.1 config is `.gg.yaml` at the project root
- 1.2 contains comments that tell a user how to get started
- 1.3 allows a user to configure the most tests that may run in parallel
- 1.4 puts each option directly under a one line comment describing it
- 1.5 separates options with a blank line

## 2. evals
- 2.1 values in `.gg.yaml` are read in

## 3. options
- 3.1 allows a user to configure a model (default opus)
- 3.2 allows a user to configure a thinking level (default low)
- 3.3 allows a user to configure an inference provider (default anthropic oauth)
- 3.4 allows a user to configure the most tokens an eval may use (default 5000)
- 3.5 allows a user to configure the most iterations `gg apply` reworks failing tests (default 3)
