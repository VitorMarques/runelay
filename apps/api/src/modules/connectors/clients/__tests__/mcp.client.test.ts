import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { env } from "@/config/env";
import { connectMcpRemote, connectStdio, loadConnection } from "@/modules/connectors/clients/mcp.client";
import type { Connection } from "@/modules/connectors/types/connector.types";
import { startMcpUpstream } from "../../../../../test/gateway-helpers";

const upstream = startMcpUpstream();
const key = { organizationId: "org-mcp-client", name: "upstream" };
const previousAllowPrivate = env.RUNELAY_ALLOW_PRIVATE_URLS;
const fixture = join(import.meta.dir, "../../../../../test/fixtures/mcp-stdio-server.ts");

const remote = (path: string, headers: Record<string, string> = {}) =>
  connectMcpRemote(key, { kind: "mcp", url: upstream.url(path), headers });

const callOf = (connection: Connection, name: string) => {
  const tool = connection.tools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`missing ${name}`);
  return tool.call;
};

let connection: Connection;

beforeAll(async () => {
  env.RUNELAY_ALLOW_PRIVATE_URLS = true;
  const connected = await remote("/mcp", { "x-upstream": "yes" });
  if (connected.error) throw new Error(connected.error.message);
  connection = connected.data;
});

afterAll(async () => {
  await connection.close();
  env.RUNELAY_ALLOW_PRIVATE_URLS = previousAllowPrivate;
  upstream.server.stop(true);
});

describe("connectMcpRemote", () => {
  test("loads every page of tools and forwards configured headers", () => {
    expect(connection.tools.map((tool) => tool.name)).toEqual([
      "echo",
      "structured",
      "failing",
      "failing_silent",
      "image",
      "plain",
      "multi",
      "throws",
      "off_schema",
    ]);
    expect(connection.tools.find((tool) => tool.name === "throws")?.description).toBe("");
    expect(connection.tools.every((tool) => tool.source === "upstream")).toBe(true);
    expect(upstream.seenHeaders.some((headers) => headers["x-upstream"] === "yes")).toBe(true);
  });

  test("unwraps each kind of tool result", async () => {
    expect(await callOf(connection, "echo")({ a: 1 })).toEqual({ data: { a: 1 }, error: null });
    expect(await callOf(connection, "structured")({})).toEqual({ data: { value: 1 }, error: null });
    expect(await callOf(connection, "plain")({})).toEqual({ data: "not json", error: null });
    expect((await callOf(connection, "image")({})).data).toEqual([
      { type: "image", data: "aGk=", mimeType: "image/png" },
    ]);
    expect((await callOf(connection, "multi")({})).data).toHaveLength(2);
  });

  test("returns structured content that breaks the tool's own output schema", async () => {
    expect(await callOf(connection, "off_schema")({})).toEqual({ data: { level: "owner" }, error: null });
  });

  test("maps tool errors and protocol errors to TOOL_FAILED", async () => {
    const failing = await callOf(connection, "failing")({});
    expect(failing.error).toMatchObject({ code: "TOOL_FAILED", message: "upstream exploded" });
    const silent = await callOf(connection, "failing_silent")({});
    expect(silent.error?.code).toBe("TOOL_FAILED");
    const thrown = await callOf(connection, "throws")({});
    expect(thrown.error?.code).toBe("TOOL_FAILED");
    expect(thrown.error?.message).toContain("no handler for throws");
  });

  test("opens a new session and retries once when the server forgets the old one", async () => {
    let session = "first";
    let initializations = 0;
    const stateful = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: async (request) => {
        const sent = request.headers.get("mcp-session-id");
        if (sent && sent !== session) return new Response("Session not found or expired", { status: 404 });
        const isInitialize = (await request.clone().text()).includes('"method":"initialize"');
        const response = await fetch(upstream.url("/mcp"), request);
        if (!isInitialize) return response;
        initializations += 1;
        const headers = new Headers(response.headers);
        headers.set("mcp-session-id", session);
        return new Response(response.body, { status: response.status, headers });
      },
    });
    try {
      const connected = await connectMcpRemote(key, {
        kind: "mcp",
        url: `http://127.0.0.1:${stateful.port}/mcp`,
        headers: {},
      });
      if (connected.error) throw new Error(connected.error.message);
      const echo = callOf(connected.data, "echo");
      session = "second";
      const results = await Promise.all([echo({ n: 1 }), echo({ n: 2 })]);
      expect(results).toEqual([
        { data: { n: 1 }, error: null },
        { data: { n: 2 }, error: null },
      ]);
      expect(initializations).toBe(2);
      await connected.data.close();
    } finally {
      stateful.stop(true);
    }
  });

  test("returns NEEDS_AUTH when the streamable endpoint asks for OAuth", async () => {
    const result = await remote("/locked");
    expect(result.error?.code).toBe("NEEDS_AUTH");
  });

  test("returns NEEDS_AUTH when only the SSE fallback asks for OAuth", async () => {
    const result = await remote("/sse-locked");
    expect(result.error?.code).toBe("NEEDS_AUTH");
  });

  test("returns CONNECTION_FAILED with the streamable error when both transports fail", async () => {
    const result = await remote("/nowhere");
    expect(result.error?.code).toBe("CONNECTION_FAILED");
    expect(result.error?.message).toContain("Streamable HTTP error");
  });

  test.each([
    ["/sse-locked", "NEEDS_AUTH"],
    ["/sse-dropped", "CONNECTION_FAILED"],
  ] as const)("closes the failed SSE fallback on %s and keeps %s when closing also fails", async (path, code) => {
    const closeTransport = SSEClientTransport.prototype.close;
    const close = spyOn(SSEClientTransport.prototype, "close").mockImplementation(async function (
      this: SSEClientTransport,
    ) {
      await closeTransport.call(this);
      throw new Error("close failed");
    });
    try {
      const result = await remote(path);
      expect(result.error?.code).toBe(code);
      expect(result.error?.message).not.toContain("close failed");
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      close.mockRestore();
    }
  });
});

describe("connection deadline", () => {
  const connectUntilDeadline = async (answer: (request: Request, expire: () => Response) => Promise<Response>) => {
    const startTimer = globalThis.setTimeout;
    let runDeadline = () => {};
    const timers = spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void, delay?: number) => {
      if ((delay ?? 0) > 60_000) runDeadline = run;
      return startTimer(run, delay);
    }) as typeof setTimeout);
    const closed = Promise.withResolvers<void>();
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (request) =>
        answer(request, () => {
          request.signal.addEventListener("abort", () => closed.resolve());
          startTimer(() => runDeadline(), 0);
          return new Response(new ReadableStream({ start: (stream) => stream.enqueue(": open\n\n") }), {
            headers: { "content-type": "text/event-stream" },
          });
        }),
    });
    try {
      const url = `http://127.0.0.1:${server.port}/mcp`;
      const result = await connectMcpRemote(key, { kind: "mcp", url, headers: {} });
      await closed.promise;
      return result;
    } finally {
      timers.mockRestore();
      server.stop(true);
    }
  };

  test("gives up and closes the stream when the SSE fallback never sends its endpoint", async () => {
    const result = await connectUntilDeadline(async (request, expire) =>
      request.method === "POST" ? new Response("bad", { status: 502 }) : expire(),
    );
    expect(result.error?.code).toBe("CONNECTION_FAILED");
    expect(result.error?.message).toContain("Streamable HTTP error");
  });

  test("gives up and closes the client when the server never answers tools/list", async () => {
    const result = await connectUntilDeadline(async (request, expire) => {
      if (request.method !== "POST") return new Response(null, { status: 405 });
      const isList = (await request.clone().text()).includes('"method":"tools/list"');
      return isList ? expire() : fetch(upstream.url("/mcp"), request);
    });
    expect(result.error).toMatchObject({
      code: "CONNECTION_FAILED",
      message: "A conexão demorou demais para abrir.",
    });
  });
});

describe("loadConnection session renewal", () => {
  const lost = () => new StreamableHTTPError(404, "Session not found or expired");
  const fakeClient = (callTool: () => Promise<unknown>, sessionId?: string) => {
    const state = { closed: false };
    const client = {
      transport: { sessionId },
      listTools: async () => ({ tools: [{ name: "run", inputSchema: { type: "object" } }] }),
      callTool,
      close: async () => {
        state.closed = true;
      },
    } as unknown as Client;
    return { client, state };
  };
  const answer = async () => ({ content: [{ type: "text", text: "done" }] });
  const load = async (client: Client, redial: () => Promise<Client>) => {
    const loaded = await loadConnection(client, "fake", redial);
    if (loaded.error) throw new Error(loaded.error.message);
    return loaded.data;
  };

  test("does not redial on a 404 when no session ID was sent", async () => {
    let redials = 0;
    const stateless = fakeClient(() => Promise.reject(lost()));
    const connected = await load(stateless.client, async () => {
      redials += 1;
      return fakeClient(answer).client;
    });
    expect((await callOf(connected, "run")({})).error?.code).toBe("TOOL_FAILED");
    expect(redials).toBe(0);
  });

  test("reports a call rejected for missing auth as NEEDS_AUTH", async () => {
    const expired = fakeClient(() => Promise.reject(new UnauthorizedError("token expired")));
    const connected = await load(expired.client, async () => fakeClient(answer).client);
    expect((await callOf(connected, "run")({})).error?.code).toBe("NEEDS_AUTH");
  });

  test("closes the stale client only after its pending calls settle", async () => {
    const late = Promise.withResolvers<never>();
    let calls = 0;
    const stale = fakeClient(() => (++calls === 1 ? Promise.reject(lost()) : late.promise), "old");
    const close = stale.client.close.bind(stale.client);
    stale.client.close = () => close().then(() => Promise.reject(new Error("close failed")));
    const connected = await load(stale.client, async () => fakeClient(answer, "new").client);
    const first = callOf(connected, "run")({});
    const second = callOf(connected, "run")({});
    expect((await first).data).toBe("done");
    expect(stale.state.closed).toBe(false);
    late.reject(lost());
    expect((await second).data).toBe("done");
    await Bun.sleep(0);
    expect(stale.state.closed).toBe(true);
  });

  test("closes the new client when the connection is closed during a redial", async () => {
    const dial = Promise.withResolvers<Client>();
    const started = Promise.withResolvers<void>();
    const fresh = fakeClient(() => Promise.reject(new Error("closed")), "new");
    const connected = await load(fakeClient(() => Promise.reject(lost()), "old").client, () => {
      started.resolve();
      return dial.promise;
    });
    const call = callOf(connected, "run")({});
    await started.promise;
    await connected.close();
    dial.resolve(fresh.client);
    expect((await call).error?.code).toBe("TOOL_FAILED");
    expect(fresh.state.closed).toBe(true);
  });

  test.each([1, 2])("closes the client once and keeps the discovery error when page %i fails", async (failingPage) => {
    let pages = 0;
    let closes = 0;
    const { client } = fakeClient(answer);
    const listTools = client.listTools.bind(client);
    client.listTools = async () => {
      pages += 1;
      if (pages === failingPage) throw new Error("discovery failed");
      return { ...(await listTools()), nextCursor: "next" };
    };
    client.close = async () => {
      closes += 1;
      throw new Error("close failed");
    };
    const loaded = await loadConnection(client, "fake");
    expect(loaded.error).toMatchObject({ code: "CONNECTION_FAILED", message: "discovery failed" });
    expect(pages).toBe(failingPage);
    expect(closes).toBe(1);
  });

  test("keeps the client open after a successful discovery", async () => {
    const { client, state } = fakeClient(answer);
    const connected = await load(client, async () => fakeClient(answer).client);
    expect(state.closed).toBe(false);
    await connected.close();
    expect(state.closed).toBe(true);
  });
});

describe("connectStdio", () => {
  test("spawns a local server and calls its tools", async () => {
    const connected = await connectStdio(
      { organizationId: "org-mcp-client", name: "local" },
      { kind: "stdio", command: process.execPath, args: [fixture], env: { FIXTURE: "1" } },
    );
    if (connected.error) throw new Error(connected.error.message);
    expect(connected.data.tools.map((tool) => `${tool.source}.${tool.name}`)).toEqual(["local.shout"]);
    expect(await callOf(connected.data, "shout")({ text: "hi" })).toEqual({ data: { shouted: "HI" }, error: null });
    await connected.data.close();
  });

  test("fails with CONNECTION_FAILED when the command does not exist", async () => {
    const result = await connectStdio(
      { organizationId: "org-mcp-client", name: "missing" },
      { kind: "stdio", command: "/nonexistent/runelay-command", args: [], env: {} },
    );
    expect(result.error?.code).toBe("CONNECTION_FAILED");
  });
});
