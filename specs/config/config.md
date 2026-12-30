# config

creates a project .gg.yaml config

## 1. requirements
- 1.1 config is `.gg.yaml` at the project root
- 1.2 sets sensible defaults
- 1.3 is minimal
- 1.4 contains comments that tell a user how to get started
- 1.5 allows a user to configure the most tests that may run in parallel at once

## 2. evals
- 2.1 checks the config is there and the values are being read in

## 3. options
- 3.1 allows a user to configure a model
- 3.2 allows a user to configure a thinking level
- 3.3 allows a user to configure an inference provider (currently only supports anthropic oauth)
- 3.4 allows a user to configure the most tokens an eval may use (default 5000)
