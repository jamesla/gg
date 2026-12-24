# IV. Backing services

Treat backing services as attached resources.

- A backing service is anything the app uses over the network: databases, queues, SMTP, caches, and third-party APIs alike.
- Local and third-party services are the same to the code: each is a resource reached by a URL or credentials held in config.
- Swapping one (a local database for a managed one) needs a config change only, no code change. Resources attach to and detach from deploys at will.
