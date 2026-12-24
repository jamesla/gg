# VI. Processes

Execute the app as one or more stateless processes.

- Processes share nothing. Anything that must persist lives in a stateful backing service, typically a database.
- Memory and local disk are only a brief single-transaction cache; never assume they hold anything for a later request or job.
- No sticky sessions: keep session state in a datastore with expiry, such as Memcached or Redis.
- Compile assets at build time, not at runtime.
