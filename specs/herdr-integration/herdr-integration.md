# herdr-integration

ensures gg integrates with herdr so that agent working and idle notifications work

## 1. requirements
- 1.1 cli notifies herdr so the gg agent appears with its status in the herdr agent pane
- 1.2 in a herdr-app terminal (`HC_TERMINAL_ID` is set) reports status as an OSC 7501 report with app `gg`
- 1.3 in a herdr pane (`HERDR_ENV=1`) reports status via `$HERDR_BIN_PATH pane report-agent`
- 1.4 reports working when apply, generate or plan starts and done when it exits
- 1.5 the OSC 7501 report is written to the tty, never to stdout or stderr

## 2. evals
- 2.1 runs gg apply and ensures that herdr agent pane gets notified of working status
- 2.2 runs gg plan in a herdr-app terminal and `hc get` shows status app `gg`, state `working`, then `done` once it exits
