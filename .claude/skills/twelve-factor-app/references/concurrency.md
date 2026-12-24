# VIII. Concurrency

Scale out via the process model.

- Processes are first-class: give each kind of work a process type (web for HTTP, worker for background jobs).
- Scale by running more processes of a type, across machines, not by growing one process.
- Never daemonize or write PID files; let the OS process manager (systemd, a cloud platform, Foreman in development) manage output streams, crashes, restarts and shutdowns.
