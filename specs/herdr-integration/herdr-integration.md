# herdr-integration

ensures gg integrates with herdr so that agent working and idle notifications work

## 1. requirements
- 1.1 cli notifies herdr so the gg agent appears with its status in the herdr agent pane
- 1.2 in a herdr-app terminal (`HC_TERMINAL_ID` is set) reports status as an OSC 7501 report with app `gg`
- 1.3 in a herdr pane (`HERDR_ENV=1`) reports status via `$HERDR_BIN_PATH pane report-agent`
- 1.4 reports working when apply, generate or plan starts and done when it exits
- 1.5 the OSC 7501 report is written to the tty, never to stdout or stderr
- 1.6 reports needs input while apply or plan waits for the user to accept or reject a fix, and working again once answered

## 2. evals
- 2.1 runs gg apply and ensures that herdr agent pane gets notified of working status
- 2.2 runs gg plan in a stubbed herdr-app terminal and the stub shows status app `gg`, state `working` while it runs, and its `turn` one higher once it exits
- 2.3 runs gg apply with an added spec that needs a fix in a stubbed herdr-app terminal and the stub shows state `blocked` while gg asks to accept the fix
