# specs

## 1. requirements
- 1.1 written in typescript
- 1.2 uses crust as cli library
- 1.3 uses nix flakes for local development and build
- 1.4 bdds are written in gherkin
- 1.5 uses pi sdk as agent 
- 1.6 installs crustjs/skills so agents can use the cli as a skill
- 1.7 uses config values from .gg.yaml
- 1.8 gg commands except init and help refuse to run unless a .gg.yaml is found in the current directory or one of its parents
- 1.9 is installable as a nix package
- 1.10 installs the latest gg skill into the repo as a local agent skill at `.agents/skills/gg` whenever `gg plan`, `gg apply` or `gg generate` runs
