# X. Dev/prod parity

Keep development, staging, and production as similar as possible.

- Close the time gap: deploy code hours or minutes after writing it.
- Close the personnel gap: developers who write code deploy it and watch it in production.
- Close the tools gap: use the same backing services (same type and version) in development as in production, not lightweight substitutes such as SQLite for Postgres. Declarative provisioning (a nix flake, containers) makes this cheap.
