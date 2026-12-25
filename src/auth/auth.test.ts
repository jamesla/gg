import { afterEach, expect, spyOn, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { pressed, sink, tempDir } from "../../tests/unit/helpers";
import { answer, auth, Lines, shown } from "./auth";

/** Restores the fetch a test watched or replaced. */
let fetched: ReturnType<typeof spyOn<typeof globalThis, "fetch">> | undefined;
afterEach(() => fetched?.mockRestore());

/** Runs `gg auth` with pi's directory `agentDir`, the user entering `entered`. */
async function run(agentDir: string, entered: string) {
  const [out, err] = [sink(), sink()];
  const code = await auth(agentDir, new Lines(pressed(entered)), out.write, err.write);
  return { code, stdout: out.text(), stderr: err.text() };
}

test("the lines entered are read one at a time, until the input ends", async () => {
  async function* chunks(): AsyncGenerator<Uint8Array> {
    for (const chunk of ["one\r\ntw", "o\n\nrest"]) {
      yield new TextEncoder().encode(chunk);
    }
  }
  const lines = new Lines(chunks());
  expect([await lines.next(), await lines.next(), await lines.next(), await lines.next(), await lines.next()]).toEqual(["one", "two", "", "rest", undefined]);
  await lines.close();
  await new Lines({ [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) }) }).close();
});

test("what pi tells the user is shown as a line, a link to sign in at on its own", () => {
  expect(shown({ type: "auth_url", url: "https://example.com/sign-in" })).toBe("Sign in to Anthropic (Claude Pro/Max):\n\n  https://example.com/sign-in\n\n");
  expect(shown({ type: "device_code", userCode: "AB-12", verificationUri: "https://example.com/code" })).toBe("Enter the code AB-12 at https://example.com/code\n");
  expect(shown({ type: "progress", message: "Exchanging..." })).toBe("Exchanging...\n");
});

test("a choice is answered with the one pi prefers, anything else with the line entered", async () => {
  const out = sink();
  const options = [{ id: "browser", label: "Browser" }, { id: "copy_code", label: "Copy code" }];
  const none = new Lines(pressed(""));
  expect(await answer({ type: "select", message: "How?", options, default: "copy_code" }, none, out.write)).toBe("copy_code");
  expect(await answer({ type: "select", message: "How?", options }, none, out.write)).toBe("browser");
  expect(await answer({ type: "select", message: "How?", options: [] }, none, out.write)).toBe("");
  expect(out.text()).toBe("");
  expect(await answer({ type: "manual_code", message: "Paste the code:" }, new Lines(pressed(" a-code \n")), out.write)).toBe("a-code");
  expect(out.text()).toBe("Paste the code:\n");
  expect(answer({ type: "text", message: "Name?" }, none, out.write)).rejects.toThrow("nothing was entered");
});

test("signing in stores the credentials where only their owner can read them, and never shows them", async () => {
  const tokens = { access_token: "the-access-token", refresh_token: "the-refresh-token", expires_in: 3600 };
  fetched = spyOn(globalThis, "fetch").mockImplementation((async () => new Response(JSON.stringify(tokens))) as unknown as typeof fetch);
  const agentDir = tempDir();
  const file = join(agentDir, "auth.json");
  writeFileSync(file, "{}\n");
  chmodSync(file, 0o644);
  const ran = await run(agentDir, "a-code\n");
  expect(ran.stderr).toBe("");
  expect(ran.code).toBe(0);
  expect(ran.stdout).toStartWith("Sign in to Anthropic (Claude Pro/Max):\n\n  https://claude.ai/oauth/authorize?");
  expect(ran.stdout).toEndWith(`Signed in to Anthropic (Claude Pro/Max). The credentials are stored in ${file}, which only you can read.\n`);
  expect(ran.stdout + ran.stderr).not.toContain("the-access-token");
  expect(ran.stdout + ran.stderr).not.toContain("the-refresh-token");
  expect(JSON.parse(readFileSync(file, "utf8")).anthropic).toMatchObject({ type: "oauth", access: "the-access-token", refresh: "the-refresh-token" });
  expect(statSync(file).mode & 0o777).toBe(0o600);
  const [url, request] = fetched.mock.calls[0] as [string, { body: string }];
  expect(url).toBe("https://platform.claude.com/v1/oauth/token");
  expect(JSON.parse(request.body)).toMatchObject({ grant_type: "authorization_code", code: "a-code" });
});

test("signing in fails without a code of this sign in, and stores nothing", async () => {
  fetched = spyOn(globalThis, "fetch");
  const agentDir = tempDir();
  const none = await run(agentDir, "");
  expect(none).toMatchObject({ code: 1, stderr: "gg: failed to authenticate: nothing was entered\n" });
  const other = await run(agentDir, "a-code#the-state-of-another-sign-in\n");
  expect(other).toMatchObject({ code: 1, stderr: "gg: failed to authenticate: OAuth state mismatch\n" });
  expect(fetched).not.toHaveBeenCalled();
  const file = join(agentDir, "auth.json");
  expect(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}).toEqual({});
});
