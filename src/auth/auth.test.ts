// spec: cli-auth-auth-1.1, cli-auth-auth-1.2
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auth, authorizeUrl, exchange, parseCode, pkce, store } from "./auth.ts";

const stubs = "../../" + "tests/bdd/support/stub-oauth.ts";

test("builds a pkce authorize url on claude.ai", () => {
  const { verifier, challenge } = pkce();
  expect(verifier).not.toBe(challenge);
  const url = new URL(authorizeUrl(challenge, "st"));
  expect(url.host).toBe("claude.ai");
  expect(url.searchParams.get("state")).toBe("st");
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
});

test("splits the pasted code", () => {
  expect(parseCode(" c#s \n")).toEqual({ code: "c", state: "s" });
  expect(parseCode("c")).toEqual({ code: "c" });
  expect(() => parseCode("  ")).toThrow("no code");
});

test("stores credentials readable only by the user, keeping others", () => {
  const dir = mkdtempSync(join(tmpdir(), "gg-unit-auth-"));
  const path = join(dir, "agent", "auth.json");
  store(path, "anthropic", { type: "oauth", access: "a", refresh: "r", expires: 1 });
  writeFileSync(path, JSON.stringify({ other: { type: "api_key" } }));
  store(path, "anthropic", { type: "oauth", access: "b", refresh: "r", expires: 1 });
  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ other: { type: "api_key" }, anthropic: { type: "oauth", access: "b", refresh: "r", expires: 1 } });
  expect(statSync(path).mode & 0o077).toBe(0);
  writeFileSync(path, "");
  store(path, "anthropic", { type: "oauth", access: "c", refresh: "r", expires: 1 });
});

test("signs in against an oauth backend", async () => {
  const { StubOAuth, STUB_ACCESS_TOKEN } = await import(stubs);
  const oauth = new StubOAuth();
  await oauth.start();
  try {
    const dir = mkdtempSync(join(tmpdir(), "gg-unit-auth-"));
    let out = "";
    await auth({ agentDir: dir, tokenUrl: oauth.tokenUrl, provider: "anthropic", write: (t) => (out += t), readLine: async () => "stub-code#s" });
    expect(out).toContain("https://claude.ai/oauth/authorize?");
    expect(out).not.toContain(STUB_ACCESS_TOKEN);
    expect(readFileSync(join(dir, "auth.json"), "utf8")).toContain(STUB_ACCESS_TOKEN);
    await auth({ agentDir: dir, tokenUrl: oauth.tokenUrl, provider: "anthropic", write: () => {}, readLine: async () => "stub-code" });
    await expect(exchange(oauth.tokenUrl.replace("token", "nothing"), "c", "s", "v")).rejects.toThrow("status 404");
    await expect(auth({ agentDir: dir, tokenUrl: "", provider: "openai", write: () => {}, readLine: async () => "" })).rejects.toThrow("not supported");
  } finally {
    await oauth.stop();
  }
});
