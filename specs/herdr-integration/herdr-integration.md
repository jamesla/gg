# herdr-integration

ensures gg integrates with herdr so that agent working and idle notifications work

## 1. requirements
- 1.1 cli notifies herdr so the gg agent appears with its status in the herdr agent pane
- 1.2 in a herdr-app terminal (`HC_TERMINAL_ID` is set) reports status as an OSC 7501 report with app `gg`
- 1.3 in a herdr pane (`HERDR_ENV=1`) reports status via `$HERDR_BIN_PATH pane report-agent`
- 1.4 reports working when apply, generate or plan starts and done when it exits
- 1.5 the OSC 7501 report is written to the tty, never to stdout or stderr
- 1.6 in a herdr-app terminal, run interactively (stdin and stdout are a tty), apply, generate and plan report done, then print `press any key to continue` to stderr and wait for a key before exiting
- 1.7 once a key is pressed gg ends the prompt's line and exits with the exit code it would have exited with; ctrl+c counts as a key
- 1.8 outside a herdr-app terminal, or when not run interactively, gg never waits: it exits with its exit code as usual

## 2. evals
- 2.1 runs gg apply and ensures that herdr agent pane gets notified of working status
- 2.2 runs gg plan in a stubbed herdr-app terminal and the stub shows status app `gg`, state `working` while it runs, and its `turn` one higher once it exits
- 2.3 runs gg plan interactively from the root shell of a stubbed herdr-app terminal and the stub still shows status app `gg`, state `done` once plan has finished, while gg waits for a key
- 2.4 presses a key and gg exits with plan's exit code, the shell is back in the foreground
- 2.5 runs gg plan in a stubbed herdr-app terminal with stdout piped and gg exits with its exit code without waiting for a key
