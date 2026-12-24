# I. Codebase

One codebase tracked in revision control, many deploys.

- One app is one repo. Several repos are a distributed system: each component is its own app.
- Several apps sharing code: factor the shared code into a library and include it through the dependency manager.
- A deploy is a running instance of the app (production, staging, each developer's copy). All deploys run the same codebase, at different versions.
