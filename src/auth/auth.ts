// `gg auth`: signs the pi sdk in to an anthropic subscription plan with oauth, and stores the
// credentials where pi reads them, readable only by the user.
// spec: cli-auth-auth-1.1, cli-auth-auth-1.2, config-config-3.3
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Anthropic's public oauth client for subscription plans. */
export const CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
export const AUTHORIZE_URL = "https://claude.ai/oauth/authorize";
export const TOKEN_URL = "https://platform.claude.com/v1/oauth/token";
export const REDIRECT_URI = "https://platform.claude.com/oauth/code/callback";
export const SCOPES = "org:create_api_key user:profile user:inference user:sessions:claude_code";

const base64url = (buffer: Buffer) => buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function pkce(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(32));
  return { verifier, challenge: base64url(createHash("sha256").update(verifier).digest()) };
}

export function authorizeUrl(challenge: string, state: string): string {
  const params = new URLSearchParams({
    code: "true",
    client_id: CLIENT_ID,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

/** Splits the pasted `code#state`. */
export function parseCode(input: string): { code: string; state?: string } {
  const value = input.trim();
  if (value === "") throw new Error("no code was pasted");
  const [code, state] = value.split("#", 2);
  return state === undefined ? { code: code! } : { code: code!, state };
}

export interface OAuthCredential {
  type: "oauth";
  access: string;
  refresh: string;
  expires: number;
}

export async function exchange(tokenUrl: string, code: string, state: string, verifier: string): Promise<OAuthCredential> {
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      client_id: CLIENT_ID,
      code,
      state,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    }),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`the token exchange failed with status ${response.status}`);
  const data = JSON.parse(body) as { access_token: string; refresh_token: string; expires_in: number };
  return { type: "oauth", access: data.access_token, refresh: data.refresh_token, expires: Date.now() + data.expires_in * 1000 - 5 * 60 * 1000 };
}

/** Stores the credential in pi's auth.json, readable and writable only by the user. */
export function store(authPath: string, provider: string, credential: OAuthCredential): void {
  mkdirSync(dirname(authPath), { recursive: true, mode: 0o700 });
  const current = existsSync(authPath) ? (JSON.parse(readFileSync(authPath, "utf8") || "{}") as Record<string, unknown>) : {};
  current[provider] = credential;
  writeFileSync(authPath, `${JSON.stringify(current, null, 2)}\n`, { mode: 0o600 });
  chmodSync(authPath, 0o600);
}

export interface AuthDeps {
  agentDir: string;
  tokenUrl: string;
  provider: string;
  write: (text: string) => void;
  readLine: () => Promise<string>;
}

export async function auth(deps: AuthDeps): Promise<void> {
  if (deps.provider !== "anthropic") throw new Error(`provider "${deps.provider}" is not supported; only anthropic is`);
  const { verifier, challenge } = pkce();
  deps.write(`Sign in to your Anthropic plan by opening:\n\n${authorizeUrl(challenge, verifier)}\n\nThen paste the code shown (code#state): `);
  const { code, state } = parseCode(await deps.readLine());
  const credential = await exchange(deps.tokenUrl, code, state ?? verifier, verifier);
  store(join(deps.agentDir, "auth.json"), deps.provider, credential);
  deps.write(`\nSigned in to ${deps.provider}; credentials stored in ${join(deps.agentDir, "auth.json")}.\n`);
}
