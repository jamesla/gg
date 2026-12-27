# feature

creates a scaffold subcommand callable via `gg scaffold feature <arg>` with the purpose of scaffolding new features

## 1. requirements
- 1.1 creates a document in ./specs/<arg>/<arg>.md
- 1.2 feature uses the template in `./feature.tpl`

## 2. evals
- 2.1 scaffolds a new hello-world feature and verifies `./specs/hello-world/hello-world.md` is created
