# V. Build, release, run

Strictly separate build and run stages.

- Build: turn the code at a commit into an executable bundle, fetching dependencies and compiling.
- Release: combine that build with the deploy's config. Each release has a unique id (a timestamp or incrementing number), is immutable, and can be rolled back to.
- Run: launch the release's processes in the execution environment.
- Never change code at runtime; a change is a new build and release. Keep the run stage minimal so it can restart unattended.
