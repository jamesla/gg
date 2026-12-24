# II. Dependencies

Explicitly declare and isolate dependencies.

- Declare every dependency, exactly, in a manifest (a nix flake, package.json, Gemfile, requirements.txt) and isolate them so nothing leaks in from the system (flake devShell, bundle exec, virtualenv).
- Never rely on a system-wide package or tool existing, curl and ImageMagick included: vendor or declare it.
- A new developer sets up with the language runtime, the dependency manager and one deterministic build command.
