# VII. Port binding

Export services via port binding.

- The app is self-contained: it embeds its webserver library as a dependency and serves by binding to a port (the port given in config, such as `PORT`), rather than being injected into a runtime webserver.
- Any protocol works this way (HTTP, XMPP, Redis protocol).
- One app bound to a port becomes a backing service for another, reached by its URL in config.
