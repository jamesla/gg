# XI. Logs

Treat logs as event streams.

- The app never routes or stores its output and never writes or manages log files: each process writes its event stream, unbuffered, to stdout, one event per line.
- In development the developer watches it in the terminal. In deploys the execution environment captures the streams of all processes and routes them to a viewer or a log indexing and analysis system (such as Splunk or Fluentd), for finding past events, graphing trends and alerting.
