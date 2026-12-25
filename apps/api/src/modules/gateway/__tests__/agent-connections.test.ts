import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import type { AgentConnectionView, CatalogMatchView, SourceAuthDetectionView } from "@runelay/shared";
import { env } from "@/config/env";
import { db } from "@/db/connection";
import { EXECUTE_WRITE_INTRO } from "@/modules/gateway/constants/codemode.constants";
import { runCode } from "@/modules/gateway/services/execute.service";
import type { GatewayCaller } from "@/modules/gateway/types/gateway.types";
import { findSource } from "@/modules/sources/repositories/source.repository";
import { HIDDEN } from "@/modules/sources/utils/redact-config";
import { startMcpUpstream, startOpenApiUpstream } from "../../../../test/gateway-helpers";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { startFakeMcp, withEnv } from "../../../../test/sources-helpers";
import { joinTeam } from "../../../../test/team-helpers";

type MethodResult<T> = { data: T; error: { code: string; message: string } | null };

const SECRET_VALUE = "upstream-secret-value-42";

const mcpUpstream = startMcpUpstream();
const openApiUpstream = startOpenApiUpstream();
const lockedMcp = startFakeMcp({ requireToken: true });
const restores: (() => void)[] = [];

let owner: TestAccount;
let ownerCaller: GatewayCaller;
let memberCaller: GatewayCaller;
let outsiderCaller: GatewayCaller;

const run = async <T>(caller: GatewayCaller, code: string, allowWrites = false) => {
  const output = await runCode(caller, code, { allowWrites });
  expect(output.error).toBeNull();
  return output.data?.result as MethodResult<T>;
};

const method = (name: string, input?: Record<string, unknown>) =>
  `return await runelay.${name}(${input ? JSON.stringify(input) : ""});`;

const toolCalls = (organizationId: string) =>
  db
    .query<{ source: string; tool: string; ok: number }, [string]>(
      "SELECT source, tool, ok FROM tool_calls WHERE organization_id = ? ORDER BY id",
    )
    .all(organizationId);

beforeAll(async () => {
  restores.push(withEnv("RUNELAY_ENABLE_EXECUTE", true));
  restores.push(withEnv("RUNELAY_ALLOW_PRIVATE_URLS", true));
  owner = await signUp("Agent Connections Owner");
  const member = await joinTeam(owner, "Agent Connections Member");
  const outsider = await signUp("Agent Connections Outsider");
  const ownerKey = await createApiKey(owner, "connections-agent");
  const memberKey = await createApiKey(member, "member-agent");
  ownerCaller = { organizationId: owner.organizationId, apiKeyId: ownerKey.id, viewerId: owner.userId };
  memberCaller = { organizationId: owner.organizationId, apiKeyId: memberKey.id, viewerId: member.userId };
  outsiderCaller = { organizationId: owner.organizationId, apiKeyId: null, viewerId: outsider.userId };
  for (const [name, apiKeyIds] of [
    ["upstream-token", [ownerKey.id]],
    ["ungranted-token", []],
  ] as const) {
    const created = await call("/v1/secrets", {
      method: "POST",
      cookie: owner.cookie,
      json: { name, value: SECRET_VALUE, apiKeyIds },
    });
    expect(created.status).toBe(201);
  }
});

afterAll(() => {
  for (const restore of restores.reverse()) restore();
  mcpUpstream.server.stop(true);
  openApiUpstream.server.stop(true);
  lockedMcp.stop();
});

describe("connection reads in execute", () => {
  test("search_catalog returns curated entries without duplicates", async () => {
    const found = await run<CatalogMatchView[]>(ownerCaller, method("search_catalog", { query: "github" }));
    expect(found.data).toEqual([
      {
        id: "github",
        name: "GitHub",
        description: expect.any(String),
        auth: "oauth",
        url: "https://api.githubcopilot.com/mcp/",
        installed: false,
        sourceName: null,
      },
    ]);
    const all = await run<CatalogMatchView[]>(ownerCaller, method("search_catalog"));
    const ids = all.data.map(({ id }) => id);
    expect(ids.length).toBeGreaterThan(1);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("detect_auth classifies a remote MCP URL like the REST endpoint", async () => {
    const open = await run<SourceAuthDetectionView>(
      ownerCaller,
      method("detect_auth", { url: mcpUpstream.url("/mcp") }),
    );
    expect(open).toEqual({ data: { auth: "none" }, error: null });
    const locked = await run<SourceAuthDetectionView>(ownerCaller, method("detect_auth", { url: lockedMcp.mcpUrl }));
    expect(locked.data.auth).toBe("oauth");
    const invalid = await run(ownerCaller, method("detect_auth", { url: "nope" }));
    expect(invalid.error?.code).toBe("INVALID_INPUT");
  });

  test("writes are refused inside execute and nothing is created", async () => {
    for (const [name, input] of [
      ["add_connection", { name: "refused", kind: "mcp", url: mcpUpstream.url("/mcp") }],
      ["install_catalog", { id: "linear" }],
      ["remove_connection", { name: "refused" }],
    ] as const) {
      const refused = await run(ownerCaller, method(name, input));
      expect(refused).toMatchObject({ data: null, error: { code: "FORBIDDEN" } });
      expect(refused.error?.message).toContain("execute_write");
    }
    expect(findSource({ organizationId: owner.organizationId, name: "refused" }).error?.code).toBe("SOURCE_NOT_FOUND");
  });
});

describe("add_connection in execute_write", () => {
  test("connects a remote MCP with a secret header resolved from a granted secret", async () => {
    const before = mcpUpstream.seenHeaders.length;
    const created = await run<AgentConnectionView>(
      ownerCaller,
      method("add_connection", {
        name: "Remote Agent",
        kind: "mcp",
        url: mcpUpstream.url("/mcp"),
        secretHeaders: { "x-upstream": { secret: "upstream-token", prefix: "Bearer " } },
      }),
      true,
    );
    expect(created.error).toBeNull();
    expect(created.data).toMatchObject({ status: "connected", name: "remote_agent" });
    expect(created.data.status === "connected" && created.data.tools).toContain("echo");
    expect(mcpUpstream.seenHeaders.slice(before)).toContainEqual({ "x-upstream": `Bearer ${SECRET_VALUE}` });
    const stored = findSource({ organizationId: owner.organizationId, name: "remote_agent" });
    expect(stored.data?.config).toMatchObject({ kind: "mcp", headers: { "x-upstream": `Bearer ${SECRET_VALUE}` } });
    const listed = await run<{ name: string; config: { headers: Record<string, string> } }[]>(
      ownerCaller,
      method("list_connections"),
    );
    expect(JSON.stringify(listed)).not.toContain(SECRET_VALUE);
    expect(listed.data.find(({ name }) => name === "remote_agent")?.config.headers).toEqual({
      "x-upstream": HIDDEN,
    });
    const calls = toolCalls(owner.organizationId);
    expect(calls).toContainEqual({ source: "runelay", tool: "add_connection", ok: 1 });
    expect(calls).toContainEqual({ source: "runelay", tool: "read_secret:upstream-token", ok: 1 });
    expect(JSON.stringify(calls)).not.toContain(SECRET_VALUE);
  });

  test("connects an OpenAPI spec with a secret query parameter", async () => {
    const created = await run<AgentConnectionView>(
      ownerCaller,
      method("add_connection", {
        name: "shop_agent",
        kind: "openapi",
        specUrl: openApiUpstream.url("/spec.json"),
        baseUrl: openApiUpstream.url("/api"),
        headers: { "x-trace": "agent" },
        query: { region: "br" },
        secretQuery: { api_key: { secret: "upstream-token" } },
      }),
      true,
    );
    expect(created.data).toMatchObject({ status: "connected", name: "shop_agent" });
    const stored = findSource({ organizationId: owner.organizationId, name: "shop_agent" });
    expect(stored.data?.config).toMatchObject({
      kind: "openapi",
      baseUrl: openApiUpstream.url("/api"),
      headers: { "x-trace": "agent" },
      query: { region: "br", api_key: SECRET_VALUE },
    });
  });

  test("returns needs_auth with the panel URL when the remote asks for OAuth", async () => {
    const created = await run<AgentConnectionView>(
      ownerCaller,
      method("add_connection", { name: "locked agent", kind: "mcp", url: lockedMcp.mcpUrl }),
      true,
    );
    expect(created.data).toEqual({
      status: "needs_auth",
      name: "locked_agent",
      authorizeUrl: `${env.PUBLIC_URL}/connectors/locked_agent`,
    });
  });

  test("reports a connection that failed without leaking secrets", async () => {
    const created = await run<AgentConnectionView>(
      ownerCaller,
      method("add_connection", {
        name: "broken_agent",
        kind: "mcp",
        url: mcpUpstream.url("/missing"),
        secretHeaders: { authorization: { secret: "upstream-token" } },
      }),
      true,
    );
    expect(created.data).toMatchObject({ status: "error", name: "broken_agent" });
    expect(JSON.stringify(created)).not.toContain(SECRET_VALUE);
  });

  test("refuses secrets in plain headers or query", async () => {
    for (const extra of [{ headers: { Authorization: SECRET_VALUE } }, { query: { token: SECRET_VALUE } }]) {
      const refused = await run(
        ownerCaller,
        method("add_connection", { name: "plain", kind: "mcp", url: mcpUpstream.url("/mcp"), ...extra }),
        true,
      );
      expect(refused.error?.code).toBe("INVALID_INPUT");
      expect(refused.error?.message).toContain("secretHeaders");
      expect(JSON.stringify(refused)).not.toContain(SECRET_VALUE);
    }
  });

  test("refuses secrets not granted to the key, missing ones and calls without a key", async () => {
    for (const secret of ["ungranted-token", "missing-token"]) {
      const refused = await run(
        ownerCaller,
        method("add_connection", {
          name: "ungranted",
          kind: "mcp",
          url: mcpUpstream.url("/mcp"),
          secretHeaders: { "x-upstream": { secret } },
        }),
        true,
      );
      expect(refused.error?.code).toBe("FORBIDDEN");
      expect(refused.error?.message).toContain(secret);
    }
    const unlinked = { ...ownerCaller, apiKeyId: null };
    const keyless = await run(
      unlinked,
      method("add_connection", {
        name: "keyless",
        kind: "openapi",
        specUrl: openApiUpstream.url("/spec.json"),
        secretQuery: { api_key: { secret: "upstream-token" } },
      }),
      true,
    );
    expect(keyless.error?.code).toBe("FORBIDDEN");
    expect(JSON.stringify(toolCalls(owner.organizationId))).not.toContain(SECRET_VALUE);
    expect(findSource({ organizationId: owner.organizationId, name: "ungranted" }).error?.code).toBe(
      "SOURCE_NOT_FOUND",
    );
  });

  test("validates input like REST", async () => {
    const noUrl = await run(ownerCaller, method("add_connection", { name: "x", kind: "mcp" }), true);
    expect(noUrl.error?.code).toBe("INVALID_INPUT");
    const noSpec = await run(ownerCaller, method("add_connection", { name: "x", kind: "openapi" }), true);
    expect(noSpec.error?.code).toBe("INVALID_INPUT");
    const badUrl = await run(ownerCaller, method("add_connection", { name: "x", kind: "mcp", url: "not a url" }), true);
    expect(badUrl.error?.code).toBe("INVALID_INPUT");
    const ftp = await run(
      ownerCaller,
      method("add_connection", { name: "x", kind: "mcp", url: "ftp://example.com/mcp" }),
      true,
    );
    expect(ftp.error?.code).toBe("INVALID_INPUT");
    const duplicate = await run(
      ownerCaller,
      method("add_connection", { name: "remote_agent", kind: "mcp", url: mcpUpstream.url("/mcp") }),
      true,
    );
    expect(duplicate.error).toMatchObject({
      code: "ALREADY_EXISTS",
      message: 'Já existe uma conexão chamada "remote_agent".',
    });
  });

  test("blocks private addresses unless the server allows them", async () => {
    const restore = withEnv("RUNELAY_ALLOW_PRIVATE_URLS", false);
    try {
      const blocked = await run(
        ownerCaller,
        method("add_connection", { name: "internal", kind: "mcp", url: "http://127.0.0.1:9/mcp" }),
        true,
      );
      expect(blocked.error?.code).toBe("FORBIDDEN");
      expect(blocked.error?.message).toContain("rede interna");
    } finally {
      restore();
    }
  });

  test("needs connections.create", async () => {
    const refused = await run(
      outsiderCaller,
      method("add_connection", { name: "outsider", kind: "mcp", url: mcpUpstream.url("/mcp") }),
      true,
    );
    expect(refused.error?.code).toBe("FORBIDDEN");
    const install = await run(outsiderCaller, method("install_catalog", { id: "linear" }), true);
    expect(install.error?.code).toBe("FORBIDDEN");
  });
});

describe("install_catalog in execute_write", () => {
  test("installs a curated entry and returns needs_auth for an OAuth one", async () => {
    const installed = await run<AgentConnectionView>(ownerCaller, method("install_catalog", { id: "gmail" }), true);
    expect(installed.data).toEqual({
      status: "needs_auth",
      name: "gmail",
      authorizeUrl: `${env.PUBLIC_URL}/connectors/gmail`,
    });
    const found = await run<CatalogMatchView[]>(ownerCaller, method("search_catalog", { query: "gmail" }));
    expect(found.data[0]).toMatchObject({ id: "gmail", installed: true, sourceName: "gmail" });
  });

  test("reports an entry that cannot connect and refuses unknown ids", async () => {
    const offline = spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(() => Promise.reject(new Error("offline")), { preconnect: globalThis.fetch.preconnect }),
    );
    try {
      const installed = await run<AgentConnectionView>(
        ownerCaller,
        method("install_catalog", { id: "linear", name: "Linear Two" }),
        true,
      );
      expect(installed.data).toMatchObject({ status: "error", name: "linear_two" });
    } finally {
      offline.mockRestore();
    }
    const unknown = await run(ownerCaller, method("install_catalog", { id: "nope" }), true);
    expect(unknown.error?.code).toBe("CATALOG_ITEM_NOT_FOUND");
  });
});

describe("remove_connection in execute_write", () => {
  test("needs connections.delete", async () => {
    const refused = await run(memberCaller, method("remove_connection", { name: "shop_agent" }), true);
    expect(refused.error?.code).toBe("FORBIDDEN");
    expect(findSource({ organizationId: owner.organizationId, name: "shop_agent" }).error).toBeNull();
  });

  test("removes a connection the caller may delete", async () => {
    const removed = await run(ownerCaller, method("remove_connection", { name: "shop_agent" }), true);
    expect(removed).toEqual({ data: null, error: null });
    expect(findSource({ organizationId: owner.organizationId, name: "shop_agent" }).error?.code).toBe(
      "SOURCE_NOT_FOUND",
    );
    const missing = await run(ownerCaller, method("remove_connection", { name: "shop_agent" }), true);
    expect(missing.error?.code).toBe("SOURCE_NOT_FOUND");
    const listed = await body<{ name: string }[]>(await call("/v1/sources", { cookie: owner.cookie }));
    expect(listed.data.map(({ name }) => name)).not.toContain("shop_agent");
  });
});

describe("tool description", () => {
  test("describes the new methods and execute_write mentions adding connections", async () => {
    const types = await run<{ types: string }>(ownerCaller, `return await codemode.describe({ path: "runelay" });`);
    for (const name of ["search_catalog", "detect_auth", "install_catalog", "add_connection", "remove_connection"]) {
      expect(types.data.types).toContain(name);
    }
    expect(types.data.types).toContain("AgentConnectionView");
    expect(EXECUTE_WRITE_INTRO).toContain("add connections");
  });
});
