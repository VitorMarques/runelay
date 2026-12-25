import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { JsonSchemaValidator, jsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/types.js";
import { attempt, errorMessage, fail, type McpRemoteConfig, ok, type Result, type StdioConfig } from "@runelay/shared";
import { CLIENT_INFO, CONNECT_TIMEOUT_MS } from "@/modules/connectors/constants/connector.constants";
import type { Connection, Tool } from "@/modules/connectors/types/connector.types";
import { createOAuthFetch, createOAuthProvider } from "@/modules/oauth/providers/oauth-client.provider";
import { findSource } from "@/modules/sources/repositories/source.repository";
import type { SourceKey } from "@/modules/sources/types/source.types";

// Some servers, such as Google Search Console, break their own output schema. The SDK would discard the whole answer.
const acceptAnyOutput: jsonSchemaValidator = {
  getValidator<T>(): JsonSchemaValidator<T> {
    return (input) => ({ valid: true, data: input as T, errorMessage: undefined });
  },
};

const createClient = () => new Client(CLIENT_INFO, { jsonSchemaValidator: acceptAnyOutput });

const unwrapToolResult = (result: CallToolResult): Result<unknown> => {
  const text = result.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
  if (result.isError) return fail("TOOL_FAILED", text || undefined);
  if (result.structuredContent) return ok(result.structuredContent);
  if (result.content.length !== 1 || result.content[0]?.type !== "text") return ok(result.content);
  try {
    return ok(JSON.parse(text));
  } catch {
    return ok(text);
  }
};

// A 404 means the server dropped our session (restart or idle expiry) and never ran the request.
const isSessionLost = (error: unknown) => error instanceof StreamableHTTPError && error.code === 404;

export const loadConnection = async (
  initial: Client,
  source: string,
  redial?: () => Promise<Client>,
): Promise<Result<Connection>> =>
  attempt(async () => {
    let client = initial;
    let closed = false;
    let redialing: Promise<void> | undefined;
    const inFlight = new Set<Promise<unknown>>();
    const adopt = async (fresh: Client) => {
      if (closed) return fresh.close();
      const stale = client;
      const staleCalls = [...inFlight];
      client = fresh;
      inFlight.clear();
      // Closing right away would abort parallel calls before they get their own 404 and retry.
      void Promise.allSettled(staleCalls)
        .then(() => stale.close())
        .catch(() => {});
    };
    const renew = (stale: Client) => {
      if (client !== stale) return;
      redialing ??= redial?.()
        .then(adopt)
        .finally(() => {
          redialing = undefined;
        });
      return redialing;
    };
    const callUpstream = async (params: { name: string; arguments: Record<string, unknown> }) => {
      const used = client;
      const sessionId = used.transport?.sessionId;
      const request = used.callTool(params);
      inFlight.add(request);
      try {
        return await request;
      } catch (error) {
        if (!redial || !sessionId || !isSessionLost(error)) throw error;
        await renew(used);
        return client.callTool(params);
      } finally {
        inFlight.delete(request);
      }
    };
    const tools: Tool[] = [];
    let cursor: string | undefined;
    do {
      const page = await client.listTools({ cursor }).catch(async (error) => {
        await initial.close().catch(() => {});
        throw error;
      });
      for (const tool of page.tools) {
        tools.push({
          name: tool.name,
          source,
          description: tool.description ?? "",
          inputSchema: tool.inputSchema,
          readOnly: tool.annotations?.readOnlyHint === true,
          call: async (args) => {
            try {
              return unwrapToolResult((await callUpstream({ name: tool.name, arguments: args })) as CallToolResult);
            } catch (error) {
              if (error instanceof UnauthorizedError) return fail("NEEDS_AUTH");
              return fail("TOOL_FAILED", errorMessage(error));
            }
          },
        });
      }
      cursor = page.nextCursor;
    } while (cursor);
    const close = () => {
      closed = true;
      return client.close();
    };
    return { tools, close };
  }, "CONNECTION_FAILED");

const withinDeadline = async <T>(client: Client, deadline: number, step: Promise<T>): Promise<T> => {
  const expired = Promise.withResolvers<never>();
  const timer = setTimeout(
    () => {
      expired.reject(new Error("A conexão demorou demais para abrir."));
      void Promise.allSettled([client.close()]);
    },
    Math.max(0, deadline - performance.now()),
  );
  try {
    return await Promise.race([step, expired.promise]);
  } finally {
    clearTimeout(timer);
  }
};

const connectFailed = (error: unknown) => fail("CONNECTION_FAILED", errorMessage(error));

export const connectMcpRemote = async (key: SourceKey, config: McpRemoteConfig): Promise<Result<Connection>> => {
  const oauth = findSource(key).data?.oauth;
  if (oauth?.customClient && !oauth.tokens) return fail("NEEDS_AUTH");
  const deadline = performance.now() + CONNECT_TIMEOUT_MS;
  const url = new URL(config.url);
  const options = {
    authProvider: createOAuthProvider(key),
    requestInit: { headers: config.headers },
    fetch: createOAuthFetch(key),
  };
  const client = createClient();
  try {
    await withinDeadline(client, deadline, client.connect(new StreamableHTTPClientTransport(url, options)));
  } catch (streamableError) {
    if (streamableError instanceof UnauthorizedError) return fail("NEEDS_AUTH");
    try {
      await withinDeadline(client, deadline, client.connect(new SSEClientTransport(url, options)));
    } catch (sseError) {
      await client.close().catch(() => {});
      if (sseError instanceof UnauthorizedError) return fail("NEEDS_AUTH");
      return fail("CONNECTION_FAILED", errorMessage(streamableError));
    }
  }
  const redial = async () => {
    const fresh = createClient();
    await fresh.connect(new StreamableHTTPClientTransport(url, options));
    return fresh;
  };
  return withinDeadline(client, deadline, loadConnection(client, key.name, redial)).catch(connectFailed);
};

export const connectStdio = async ({ name }: SourceKey, config: StdioConfig): Promise<Result<Connection>> => {
  const client = createClient();
  const transport = new StdioClientTransport({
    command: config.command,
    args: config.args,
    env: { PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin", HOME: process.env.HOME ?? "/tmp", ...config.env },
    stderr: "ignore",
  });
  const deadline = performance.now() + CONNECT_TIMEOUT_MS;
  const connected = await attempt(
    () => withinDeadline(client, deadline, client.connect(transport)),
    "CONNECTION_FAILED",
  );
  if (connected.error) return connected;
  return withinDeadline(client, deadline, loadConnection(client, name)).catch(connectFailed);
};
