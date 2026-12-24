# XII. Admin processes

Run admin/management tasks as one-off processes.

- One-off tasks (database migrations, a console or REPL, one-time scripts) run in an identical environment to the app's long-running processes: the same release, codebase and config.
- Ship admin code with the app code so it cannot drift.
- Run it with the same dependency isolation as the app, such as `bundle exec rake db:migrate` or a command inside the app's nix devShell.
