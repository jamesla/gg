# IX. Disposability

Maximize robustness with fast startup and graceful shutdown.

- Processes can start or stop at a moment's notice: start in seconds, so releases and scaling are fast.
- On SIGTERM shut down gracefully: a web process stops listening, finishes its current requests and exits; a worker returns its current job to the queue.
- Make jobs reentrant (transactional or idempotent) and robust against sudden death, which crash-only design handles.
