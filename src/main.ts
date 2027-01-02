// gg's entry: a bdd worker when gg test started it as one, else the cli.
// spec: specs-1.1, specs-1.2
import { execute } from "crustjs";
import { app } from "./cli/app.ts";
import { WORKER_ENV } from "./test/bdd.ts";
import { runWorker } from "./test/bdd-worker.ts";

const worker = process.env[WORKER_ENV];
if (worker) {
  await runWorker(process.cwd(), worker, (text) => process.stdout.write(text));
  process.exit(0);
}
await execute(app);
