// `gg auth`: authenticates the pi sdk to an inference provider. The user signs in to their
// anthropic subscription plan, and pi keeps the credentials in its credentials file, which
// only its owner may read or write.

import { chmodSync, existsSync } from "node:fs";
import { join } from "node:path";

import { getAgentDir, ModelRuntime } from "@earendil-works/pi-coding-agent";

import { EXIT_FAILURE, EXIT_OK } from "../cli/exit";
import { reason } from "../state/lock";
import type { Write } from "../agent/log";

/** The inference provider gg signs in to, as pi names it. */
const PROVIDER = "anthropic";
/** The subscription plans of the provider, as pi names them. */
const PLAN = "Anthropic (Claude Pro/Max)";
/** The file, in pi's directory, pi keeps its credentials in. */
const CREDENTIALS_FILE = "auth.json";
/** The mode of a file only its owner can read or write. */
const OWNER_ONLY = 0o600;
/** Where pi exchanges the code of a sign in for the credentials: anthropic's oauth token endpoint. */
export const TOKEN_URL = "https://platform.claude.com/v1/oauth/token";

/**
 * `fetcher`, but sending what it would send to `from` to `to` instead: how gg attaches
 * the oauth backend its config names, a backing service, in place of anthropic's.
 */
export function redirect(fetcher: typeof fetch, from: string, to: string): typeof fetch {
  const redirected = (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== from) {
      return fetcher(input, init);
    }
    return fetcher(input instanceof Request ? new Request(to, input) : to, init);
  };
  return Object.assign(redirected, fetcher);
}

/** How pi talks to the user while they sign in. */
type Interaction = Parameters<ModelRuntime["login"]>[2];
/** Something pi asks the user while they sign in. */
export type Prompt = Parameters<Interaction["prompt"]>[0];
/** Something pi tells the user while they sign in. */
export type Notice = Parameters<Interaction["notify"]>[0];

/** The lines the user enters, one at a time. */
export class Lines {
  private readonly chunks: AsyncIterator<Uint8Array>;
  private readonly decoder = new TextDecoder();
  private entered = "";

  constructor(input: AsyncIterable<Uint8Array>) {
    this.chunks = input[Symbol.asyncIterator]();
  }

  /** The next line entered, without its end, or nothing when the input has ended. */
  async next(): Promise<string | undefined> {
    for (;;) {
      const end = this.entered.indexOf("\n");
      if (end >= 0) {
        const line = this.entered.slice(0, end);
        this.entered = this.entered.slice(end + 1);
        return line.replace(/\r$/, "");
      }
      const { done, value } = await this.chunks.next();
      if (done) {
        const rest = this.entered;
        this.entered = "";
        return rest === "" ? undefined : rest;
      }
      this.entered += this.decoder.decode(value, { stream: true });
    }
  }

  /** Stops reading, so that the input does not keep gg from ending. */
  async close(): Promise<void> {
    await this.chunks.return?.();
  }
}

/** What pi tells the user while they sign in, as gg shows it. */
export function shown(notice: Notice): string {
  if (notice.type === "auth_url") {
    return `Sign in to ${PLAN}:\n\n  ${notice.url}\n\n`;
  }
  if (notice.type === "device_code") {
    return `Enter the code ${notice.userCode} at ${notice.verificationUri}\n`;
  }
  return `${notice.message}\n`;
}

/**
 * Answers what pi asks while the user signs in. A choice is answered with the one pi
 * prefers, else its first: the sign in through the browser. Anything else is asked on
 * `out` and answered with the line the user enters.
 */
export async function answer(prompt: Prompt, lines: Lines, out: Write): Promise<string> {
  if (prompt.type === "select") {
    return prompt.default ?? prompt.options[0]?.id ?? "";
  }
  out(`${prompt.message}\n`);
  const line = await lines.next();
  if (line === undefined) {
    throw new Error("nothing was entered");
  }
  return line.trim();
}

/** Lets only its owner read or write the credentials file, if there is one. */
function secure(file: string): void {
  if (existsSync(file)) {
    chmodSync(file, OWNER_ONLY);
  }
}

/**
 * Signs pi in to the user's anthropic subscription plan: shows the link to sign in at on
 * `out`, then waits for the browser to come back or for the user to enter the code, read
 * from `lines`. Pi stores the credentials in its credentials file, in `agentDir` or else
 * pi's own directory; gg never shows them. The code is exchanged at `tokenUrl`, else at
 * anthropic's token endpoint. Returns the exit code.
 */
export async function auth(agentDir: string | undefined, lines: Lines, out: Write, err: Write, tokenUrl?: string): Promise<number> {
  const dir = agentDir ?? getAgentDir();
  const file = join(dir, CREDENTIALS_FILE);
  const fetched = globalThis.fetch;
  if (tokenUrl !== undefined) {
    globalThis.fetch = redirect(fetched, TOKEN_URL, tokenUrl);
  }
  try {
    secure(file);
    const modelRuntime = await ModelRuntime.create({ authPath: file, modelsPath: join(dir, "models.json") });
    try {
      await modelRuntime.login(PROVIDER, "oauth", {
        prompt: (prompt) => answer(prompt, lines, out),
        notify: (notice) => out(shown(notice)),
      });
    } finally {
      await modelRuntime.dispose();
    }
    secure(file);
    out(`Signed in to ${PLAN}. The credentials are stored in ${file}, which only you can read.\n`);
    return EXIT_OK;
  } catch (thrown) {
    err(`gg: failed to authenticate: ${reason(thrown)}\n`);
    return EXIT_FAILURE;
  } finally {
    globalThis.fetch = fetched;
  }
}
