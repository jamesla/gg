# specs

## 1. requirements
# tech stack
- 1.1 written in typescript
- 1.2 uses crust as cli library
- 1.3 uses nix flakes for local development and build
- 1.4 bdds are written in gherkin
- 1.5 uses pi sdk as agent 
- 1.6 installs crustjs/skills so agents can use the cli as a skill
#coding
- 1.7 100% unit test coverage
- 1.8 src follows twelve-factor app principles
- 1.9 never implements scripts
- 1.10 all code lives in ./src (including eval harness)
- 1.11 ensure readme fully documents the system in enough detail that the project could be open sourced
# agent
- 1.12 skills follow the agentskills.io format, including evals
- 1.13 each skill eval consumes under 5000 tokens
- 1.14 skills use progressive disclosure
- 1.15 does not use the claude code cli
- 1.16 in ./src use feature grouped folder structure
- 1.17 is installable as a nix package
# herdr
- 1.18 cli notifies herdr so the gg agent appears with its status in the herdr agent pane
- 1.19 uses config values from .gg.yaml
- 1.20 gg commands except init and help refuse to run unless a .gg.yaml is found in the current directory or one of its parents
