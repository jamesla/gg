// spec: cli-test-test-1.2, cli-test-test-1.3, config-config-1.3, cli-apply-apply-1.6, cli-auth-auth-1.1
import { expect, test } from "bun:test";
import { PassThrough } from "node:stream";
import { readLine, waitForKey } from "../io/io.ts";
import { bunCommand, bunEnv, isCompiled, selfCommand, selfShellEnv } from "../self/self.ts";
import { Pool } from "./pool.ts";

test("runs no more than its size at once", async () => {
  const pool = new Pool(2);
  let running = 0;
  let most = 0;
  const work = () =>
    pool.run(async () => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return 1;
    });
  expect(await Promise.all([work(), work(), work(), work()])).toEqual([1, 1, 1, 1]);
  expect(most).toBe(2);
});

test("runs itself and bun whether compiled or not", () => {
  expect(isCompiled("/$bunfs/root/gg")).toBe(true);
  expect(isCompiled("B:/~BUN/root/gg")).toBe(true);
  expect(isCompiled("/src/main.ts")).toBe(false);
  expect(isCompiled()).toBe(false);
  expect(selfCommand("/$bunfs/root/gg", "/bin/gg")).toEqual(["/bin/gg"]);
  expect(selfCommand("/src/main.ts", "/bin/bun")).toEqual(["/bin/bun", "/src/main.ts"]);
  expect(selfCommand()).toHaveLength(2);
  expect(bunCommand("/bin/gg")).toEqual(["/bin/gg"]);
  expect(bunCommand()).toEqual([process.execPath]);
  expect(bunEnv({ A: "1" })).toEqual({ A: "1", BUN_BE_BUN: "1" });
  expect(bunEnv().BUN_BE_BUN).toBe("1");
});

test("reads a pasted line, or what came before the end", async () => {
  const input = new PassThrough();
  const line = readLine(input);
  input.write("code#st");
  input.write("ate\r\nmore\n");
  expect(await line).toBe("code#state");
  const ended = new PassThrough();
  const rest = readLine(ended);
  ended.end("partial");
  expect(await rest).toBe("partial");
});

test("waits for a key, or the end of input", async () => {
  const input = new PassThrough();
  const key = waitForKey(input);
  input.write("x");
  await key;
  const ended = new PassThrough();
  const end = waitForKey(ended);
  ended.end();
  await end;
  const raw: boolean[] = [];
  const tty = Object.assign(new PassThrough(), { isTTY: true, setRawMode: (r: boolean) => void raw.push(r) });
  const press = waitForKey(tty);
  tty.write("k");
  await press;
  expect(raw).toEqual([true, false]);
});

// spec: cli-test-test-1.1, cli-test-test-1.2
test("exports gg and bun as bash functions for eval agents", () => {
  const env = selfShellEnv("/src/main.ts", "/bin/bun");
  expect(env["BASH_FUNC_gg%%"]).toBe(`() { '/bin/bun' '/src/main.ts' "$@"; }`);
  expect(env["BASH_FUNC_bun%%"]).toBe(`() { BUN_BE_BUN=1 '/bin/bun' "$@"; }`);
  const r = Bun.spawnSync(["bash", "-c", "gg --version"], { env: { ...process.env, ...selfShellEnv(`${import.meta.dir}/../main.ts`) }, cwd: import.meta.dir });
  expect(r.stdout.toString()).toMatch(/\d+\.\d+\.\d+/);
});
