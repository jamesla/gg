# apply

creates a apply subcommand callable via `gg apply` that lints and then generates

## 1. requirements
- 1.1 runs `gg lint --fix`
- 1.2 once completed runs gg generate

## 2. evals
- 2.1 scaffolds a new app (using mktemp), adds a new feature and `gg apply` is successful
