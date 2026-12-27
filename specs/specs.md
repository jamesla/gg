# specs

## 1. requirements
- 1.1 tech stack
- 1.2 written in typescript
- 1.3 uses crust as cli library
- 1.4 uses nix flakes for local development and build
- 1.5 bdds are written in gherkin
- 1.6 uses pi sdk as agent 
- 1.7 installs crustjs/skills so agents can use the cli as a skill
- 1.8 uses config values from .gg.yaml
- 1.9 gg commands except init and help refuse to run unless a .gg.yaml is found in the current directory or one of its parents
- 1.10 is installable as a nix package
