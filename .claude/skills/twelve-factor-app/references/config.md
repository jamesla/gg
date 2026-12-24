# III. Config

Store config in the environment.

- Config is everything that varies between deploys: resource handles to databases and other backing services, credentials to external services, per-deploy values such as the canonical hostname.
- Store it in environment variables, never as constants in the code and never in config files checked into the repo. Test: the code could be open-sourced now without leaking a credential.
- Env vars are language and OS agnostic and easy to change between deploys without changing code.
- Do not group config into named environments (development, test, production); each env var is independent and set per deploy.
- Internal app config that does not vary between deploys (such as routes) is code, not config.
