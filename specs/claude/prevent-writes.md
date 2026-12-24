# prevent-writes

creates a project-level claude hook that restricts where claude may write

## 1. requirements
- 1.1 claude may not write to ./specs
- 1.2 only generate skill may write to ./tests/bdd
- 1.3 only generate skill may write to ./src
