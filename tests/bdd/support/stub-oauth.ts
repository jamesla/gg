// A stub of Anthropic's OAuth backend, so `gg auth` never reaches the real one.
// gg is pointed at it with GG_ANTHROPIC_TOKEN_URL. The authorize step is done by the
// steps themselves: they read the state from the URL gg prints and paste `code#state`.
//
// Run standalone (`bun tests/bdd/support/stub-oauth.ts`) for an eval: it prints the
// environment to export.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export const STUB_ACCESS_TOKEN = "stub-access-token-5f3a";
export const STUB_REFRESH_TOKEN = "stub-refresh-token-9c1e";
export const STUB_CODE = "stub-code";

export class StubOAuth {
  private server?: Server;
  readonly tokenRequests: string[] = [];
  port = 0;

  async start(): Promise<number> {
    this.server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname.endsWith("/token")) {
        this.tokenRequests.push(Buffer.concat(chunks).toString("utf8"));
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({ access_token: STUB_ACCESS_TOKEN, refresh_token: STUB_REFRESH_TOKEN, expires_in: 3600 }),
        );
        return;
      }
      if (url.pathname.endsWith("/authorize")) {
        res.writeHead(200).end(`${STUB_CODE}#${url.searchParams.get("state") ?? ""}`);
        return;
      }
      res.writeHead(404).end("not found");
    });
    await new Promise<void>((resolve) => this.server!.listen(0, "127.0.0.1", resolve));
    this.port = (this.server.address() as AddressInfo).port;
    return this.port;
  }

  get tokenUrl(): string {
    return `http://127.0.0.1:${this.port}/v1/oauth/token`;
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    this.server.closeAllConnections?.();
    await new Promise<void>((resolve) => this.server!.close(() => resolve()));
  }
}

if ((import.meta as any).main) {
  const stub = new StubOAuth();
  await stub.start();
  console.log(`export GG_ANTHROPIC_TOKEN_URL=${stub.tokenUrl}`);
  console.log(`# stub oauth listening; paste "${STUB_CODE}#<state from the printed URL>" when gg auth asks for the code`);
  console.log(`# it answers with access token ${STUB_ACCESS_TOKEN}`);
}
