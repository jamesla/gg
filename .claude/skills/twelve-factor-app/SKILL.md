---
name: twelve-factor-app
description: The twelve-factor app methodology (https://12factor.net) for building software-as-a-service. Where to keep configuration, settings and secrets, dependencies, backing services, builds and releases, stateless processes, ports, scaling, startup and shutdown, dev/prod parity, logs and admin tasks. Use when writing, designing or reviewing software, or asked how or where something should be done in an app; answer from the factor's reference, naming the factor.
---

Read only the one reference that fits the question, then answer from it, naming the factor.

- one repo per app, many deploys, shared code: references/codebase.md
- declaring and isolating dependencies, system tools: references/dependencies.md
- configuration, settings, credentials, secrets, env vars, per-environment values: references/config.md
- databases, queues, caches, third-party services as attached resources: references/backing-services.md
- build, release and run stages, releases, rollbacks: references/build-release-run.md
- stateless processes, sessions, local state: references/processes.md
- webservers, ports, exporting a service: references/port-binding.md
- scaling, process types, daemons: references/concurrency.md
- startup, graceful shutdown, SIGTERM, crash-safe jobs: references/disposability.md
- keeping development, staging and production alike: references/dev-prod-parity.md
- logging, log files, stdout: references/logs.md
- migrations, consoles, one-off scripts: references/admin-processes.md
