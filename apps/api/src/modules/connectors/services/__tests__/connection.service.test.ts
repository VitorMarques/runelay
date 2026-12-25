import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { fail, ok } from "@runelay/shared";
import { db } from "@/db/connection";
import * as openapiClient from "@/modules/connectors/clients/openapi.client";
import { SEARCH_CONNECT_WAIT_MS } from "@/modules/connectors/constants/connector.constants";
import {
  connectSource,
  disconnectSource,
  findTool,
  listLiveTools,
  listSourceTools,
} from "@/modules/connectors/services/connection.service";
import { runCode } from "@/modules/gateway/services/execute.service";
import {
  findSource,
  updateEnabled,
  updateStatus,
  upsertSource,
} from "@/modules/sources/repositories/source.repository";
import { createAccount } from "../../../../../test/account-helpers";
import type { TestAccount } from "../../../../../test/helpers";
import { closedUrl, type FakeMcpServer, INLINE_SPEC, startFakeMcp, withEnv } from "../../../../../test/sources-helpers";

let account: TestAccount;
let server: FakeMcpServer;
let locked: FakeMcpServer;
let restore: () => void;

const key = (name: string) => ({ organizationId: account.organizationId, name });

beforeAll(async () => {
  restore = withEnv("RUNELAY_ALLOW_PRIVATE_URLS", true);
  account = await createAccount("Connections");
  server = startFakeMcp();
  locked = startFakeMcp({ requireToken: true });
  upsertSource(account.organizationId, { name: "remote", config: { kind: "mcp", url: server.mcpUrl, headers: {} } });
  upsertSource(account.organizationId, {
    name: "api",
    config: { kind: "openapi", spec: INLINE_SPEC, baseUrl: null, headers: {}, query: {} },
  });
  upsertSource(account.organizationId, { name: "locked", config: { kind: "mcp", url: locked.mcpUrl, headers: {} } });
  upsertSource(account.organizationId, { name: "off", config: { kind: "mcp", url: closedUrl(), headers: {} } });
  updateEnabled(key("off"), false);
});

afterAll(() => {
  restore();
  server.stop();
  locked.stop();
});

test("lists tools of enabled sources, connecting lazily and skipping sources that need auth", async () => {
  const first = await connectSource(key("locked"));
  expect(first.error?.code).toBe("NEEDS_AUTH");
  const tools = await listLiveTools(account.organizationId);
  expect(tools.data?.map((tool) => `${tool.source}.${tool.name}`).sort()).toEqual(["api.ping", "remote.echo"]);
  const again = await listLiveTools(account.organizationId);
  expect(again.data).toHaveLength(2);
});

test("reports unreadable credentials, tolerates network failures and keeps other sources callable", async () => {
  const { organizationId } = await createAccount("Unreadable");
  const spec = { kind: "openapi", spec: INLINE_SPEC, baseUrl: null, headers: {}, query: {} } as const;
  upsertSource(organizationId, { name: "healthy", config: spec });
  upsertSource(organizationId, { name: "down", config: { kind: "mcp", url: closedUrl(), headers: {} } });
  expect((await listLiveTools(organizationId)).data?.map(({ source }) => source)).toEqual(["healthy"]);

  upsertSource(organizationId, { name: "broken", config: spec });
  updateStatus({ organizationId, name: "broken" }, { status: "ok", error: null, toolCount: 5 });
  db.query("UPDATE sources SET config = 'unreadable' WHERE organization_id = ? AND name = 'broken'").run(
    organizationId,
  );
  expect((await listSourceTools({ organizationId, name: "broken" })).error?.code).toBe("STORAGE_FAILED");
  expect((await listLiveTools(organizationId)).error?.code).toBe("STORAGE_FAILED");
  expect((await findTool(organizationId, "healthy.ping")).data?.source).toBe("healthy");
});

test("finds a live tool and calls it", async () => {
  const tool = await findTool(account.organizationId, "remote.echo");
  expect(tool.data?.name).toBe("echo");
  const result = await tool.data?.call({ text: "oi" });
  expect(result?.data).toBe("oi");
});

test("connects on demand when the tool source is not live", async () => {
  await disconnectSource(key("api"));
  const tool = await findTool(account.organizationId, "api.ping");
  expect(tool.data?.source).toBe("api");
});

test("rejects names without a source prefix", async () => {
  expect((await findTool(account.organizationId, "echo")).error?.code).toBe("TOOL_NOT_FOUND");
  expect((await findTool(account.organizationId, ".echo")).error?.code).toBe("TOOL_NOT_FOUND");
});

test("reports unknown tools on a live source", async () => {
  const result = await findTool(account.organizationId, "remote.missing");
  expect(result.error?.message).toContain("remote.missing");
});

test("fails when the source cannot connect", async () => {
  expect((await findTool(account.organizationId, "ghost.tool")).error?.code).toBe("SOURCE_NOT_FOUND");
  upsertSource(account.organizationId, { name: "down", config: { kind: "mcp", url: closedUrl(), headers: {} } });
  expect((await findTool(account.organizationId, "down.tool")).error?.code).toBe("CONNECTION_FAILED");
});

test("opens one connection for simultaneous uses", async () => {
  await disconnectSource(key("api"));
  const spy = spyOn(openapiClient, "connectOpenApi");
  try {
    const found = await Promise.all([1, 2, 3].map(() => findTool(account.organizationId, "api.ping")));
    expect(found.every(({ error }) => error === null)).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  } finally {
    spy.mockRestore();
  }
});

test("waits before retrying a connection that just failed, unless asked to reconnect", async () => {
  await disconnectSource(key("api"));
  const spy = spyOn(openapiClient, "connectOpenApi").mockImplementation(async () => fail("CONNECTION_FAILED"));
  try {
    await findTool(account.organizationId, "api.ping");
    expect((await findTool(account.organizationId, "api.ping")).error?.code).toBe("CONNECTION_FAILED");
    expect(spy).toHaveBeenCalledTimes(1);
  } finally {
    spy.mockRestore();
  }
  expect((await connectSource(key("api"))).error).toBeNull();
  expect((await findTool(account.organizationId, "api.ping")).error).toBeNull();
});

test("refuses tools of a disabled source without reconnecting it", async () => {
  const result = await findTool(account.organizationId, "off.tool");
  expect(result.error?.code).toBe("TOOL_NOT_FOUND");
  expect(result.error?.message).toContain("desativada");
});

test("ignores errors while closing a connection", async () => {
  const spy = spyOn(openapiClient, "connectOpenApi").mockImplementation(async () =>
    ok({ tools: [], close: () => Promise.reject(new Error("close failed")) }),
  );
  try {
    expect((await connectSource(key("api"))).error).toBeNull();
    await disconnectSource(key("api"));
  } finally {
    spy.mockRestore();
  }
});

test("marks the source as needing auth when a live call is rejected for auth", async () => {
  const spy = spyOn(openapiClient, "connectOpenApi").mockImplementation(async () =>
    ok({
      tools: [{ name: "ping", source: "api", description: "", inputSchema: {}, call: async () => fail("NEEDS_AUTH") }],
      close: async () => {},
    }),
  );
  try {
    await connectSource(key("api"));
    expect(findSource(key("api")).data?.status).toBe("ok");
    const tool = await findTool(account.organizationId, "api.ping");
    expect((await tool.data?.call({}))?.error?.code).toBe("NEEDS_AUTH");
    expect(findSource(key("api")).data?.status).toBe("needs_auth");
    const tools = await listLiveTools(account.organizationId);
    expect(tools.data?.some((candidate) => candidate.source === "api")).toBe(false);
  } finally {
    spy.mockRestore();
  }
});

test("a search skips a connection that is still opening and finds it once it is ready", async () => {
  const { organizationId, userId } = await createAccount("Slow connector");
  const config = { kind: "openapi" as const, spec: INLINE_SPEC, baseUrl: null, headers: {}, query: {} };
  upsertSource(organizationId, { name: "ready", config });
  await connectSource({ organizationId, name: "ready" });
  upsertSource(organizationId, { name: "slow", config });
  const dial = Promise.withResolvers<Awaited<ReturnType<typeof openapiClient.connectOpenApi>>>();
  const spy = spyOn(openapiClient, "connectOpenApi").mockImplementation(() => dial.promise);
  const startTimer = globalThis.setTimeout;
  const timers = spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void, delay = 0) =>
    startTimer(run, delay > 0 && delay <= SEARCH_CONNECT_WAIT_MS ? 0 : delay)) as typeof setTimeout);
  const listed = async () => (await listLiveTools(organizationId)).data?.map(({ source }) => source);
  const searched = async () => {
    const caller = { organizationId, viewerId: userId, apiKeyId: null };
    const code = `return (await codemode.search({ query: "ping" })).data.map(({ path }) => path);`;
    return (await runCode(caller, code)).data?.result;
  };
  try {
    expect(await listed()).toEqual(["ready"]);
    const early = await searched();
    expect(early).toContain("ready.ping");
    expect(early).not.toContain("slow.ping");
    const direct = findTool(organizationId, "slow.ping");
    dial.resolve(
      ok({
        tools: [{ name: "ping", source: "slow", description: "", inputSchema: {}, call: async () => ok("pong") }],
        close: async () => {},
      }),
    );
    expect((await direct).data?.name).toBe("ping");
    expect(await listed()).toEqual(["ready", "slow"]);
    expect(await searched()).toContain("slow.ping");
    expect(spy).toHaveBeenCalledTimes(1);
  } finally {
    timers.mockRestore();
    spy.mockRestore();
  }
});
