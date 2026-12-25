// The gg binary: gg's command line, run on the process's arguments and streams.

import { registerBunOAuthFlows } from "@earendil-works/pi-ai/bun-oauth";
import { execute } from "crustjs";

import { piAgent } from "./agent/agent";
import { cli } from "./cli/cli";
import { run } from "./test/run";

// A compiled binary holds pi's sign in flows itself: pi cannot load them from its files.
registerBunOAuthFlows();
await execute(cli(piAgent, run));
