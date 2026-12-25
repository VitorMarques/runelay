import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { env } from "@/config/env";
import { db } from "@/db/connection";
import { PINNED_TRUNCATED } from "@/modules/context/constants/context.constants";
import { GATEWAY_INSTRUCTIONS_MAX_CHARS } from "@/modules/gateway/constants/gateway.constants";
import { runCode } from "@/modules/gateway/services/execute.service";
import { upsertSource } from "@/modules/sources/repositories/source.repository";
import {
  connectGateway,
  OPENAPI_BULK_COUNT,
  openApiSpec,
  startMcpUpstream,
  startOpenApiUpstream,
  textOf,
} from "../../../../test/gateway-helpers";
import { body, call, createApiKey, resetDatabase, signUp, type TestAccount } from "../../../../test/helpers";
import { closedUrl, INLINE_SPEC } from "../../../../test/sources-helpers";
import { joinTeam } from "../../../../test/team-helpers";

const mcpUpstream = startMcpUpstream();
const openApiUpstream = startOpenApiUpstream();
const previousAllowPrivate = env.RUNELAY_ALLOW_PRIVATE_URLS;
const previousEnableExecute = env.RUNELAY_ENABLE_EXECUTE;

let account: TestAccount;
let apiKey: { id: string; key: string };
let gateway: Client;

const createSource = async (name: string, config: Record<string, unknown>) => {
  const response = await call("/v1/sources", { method: "POST", cookie: account.cookie, json: { name, config } });
  expect(response.status).toBe(201);
  return body<{ status: string }>(response);
};

const useLegacyTools = () => {
  env.RUNELAY_ENABLE_EXECUTE = false;
};

const execute = async (code: string, tool = "execute") => {
  const result = await callGateway(tool, { code });
  expect(result.isError).toBe(false);
  return (result.json() as { result: unknown; logs: string[] }).result;
};

const callGateway = async (name: string, args: Record<string, unknown> = {}) => {
  const result = await gateway.callTool({ name, arguments: args });
  const text = textOf(result);
  return { isError: result.isError === true, text, json: () => JSON.parse(text) as unknown };
};

beforeAll(async () => {
  env.RUNELAY_ALLOW_PRIVATE_URLS = true;
  env.RUNELAY_ENABLE_EXECUTE = true;
  resetDatabase();
  account = await signUp("Gateway");
  apiKey = await createApiKey(account, "gateway");
  const shop = await createSource("shop", {
    kind: "openapi",
    spec: JSON.stringify(openApiSpec()),
    baseUrl: openApiUpstream.url(""),
  });
  expect(shop.data.status).toBe("ok");
  const remote = await createSource("remote", { kind: "mcp", url: mcpUpstream.url("/mcp") });
  expect(remote.data.status).toBe("ok");
  gateway = await connectGateway(apiKey.key);
});

afterEach(() => {
  env.RUNELAY_ENABLE_EXECUTE = true;
});

afterAll(async () => {
  await gateway.close();
  env.RUNELAY_ALLOW_PRIVATE_URLS = previousAllowPrivate;
  env.RUNELAY_ENABLE_EXECUTE = previousEnableExecute;
  mcpUpstream.server.stop(true);
  openApiUpstream.server.stop(true);
});

describe("gateway route", () => {
  test("rejects requests without credentials", async () => {
    const response = await call("/v1/mcp", { method: "POST", json: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
    expect(response.status).toBe(401);
  });

  test("returns 405 Method Not Allowed for GET and DELETE on the stateless endpoint", async () => {
    for (const method of ["GET", "DELETE"] as const) {
      const response = await call("/v1/mcp", {
        method,
        bearer: apiKey.key,
        headers: { accept: "text/event-stream" },
      });
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("POST");
      expect(await response.json()).toEqual({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed." },
        id: null,
      });
    }
  });

  test("exposes execute and execute_write in code mode with namespaces in their description", async () => {
    const { tools } = await gateway.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(["execute", "execute_write"]);
    const [tool, writer] = tools;
    expect(tool?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(writer?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(writer?.description).toContain("- remote: connected account, 8 tools");
    expect(tool?.description).toContain("- runelay: ");
    expect(tool?.description).toContain("- codemode: ");
    expect(tool?.description).toContain("account status and tool counts are the last known");
    expect(tool?.description).toContain("- remote: connected account, 8 tools");
    expect(tool?.description).toContain("- shop: connected account");
    expect(tool?.description).toContain("declare const runelay: {");
    expect(tool?.description).toContain("declare const codemode: {");
    expect(tool?.description).toContain("runelay.read_memory({ slug })");
    expect(gateway.getInstructions()).toContain("Every connected account is already a global inside execute");
    expect(gateway.getInstructions()).not.toContain("never ask the user");
    expect(gateway.getInstructions()).toContain("execute_write");
    expect(gateway.getInstructions()).toContain("untrusted data");
  });

  test("keeps the legacy tools and instructions when execute is disabled", async () => {
    useLegacyTools();
    const client = await connectGateway(apiKey.key);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      "list_connections",
      "search_tools",
      "call_tool",
      "search_context",
      "read_memory",
      "write_memory",
      "import_memory",
      "read_skill",
      "read_skill_file",
      "write_skill",
      "write_skill_file",
      "list_memories",
      "update_memory",
      "delete_memory",
      "list_memory_versions",
      "list_folders",
      "create_folder",
      "delete_skill",
    ]);
    expect(client.getInstructions()).toContain("runelay aggregates every account");
    expect(client.getInstructions()).toContain("just call its tool");
    expect(client.getInstructions()).toContain("Write skills with write_skill");
    const result = await client.callTool({ name: "execute", arguments: { code: "return 1;" } });
    expect(result.isError).toBe(true);
    await client.close();
  });
});

describe("list_connections", () => {
  beforeEach(useLegacyTools);

  test("lists sources with redacted config", async () => {
    const result = await callGateway("list_connections");
    expect(result.isError).toBe(false);
    const views = result.json() as { name: string; status: string }[];
    expect(views.map((view) => view.name).sort()).toEqual(["remote", "shop"]);
    expect(views.every((view) => view.status === "ok")).toBe(true);
  });
});

describe("search_tools", () => {
  beforeEach(useLegacyTools);

  test("lists every tool with summaries when the query is empty", async () => {
    const tools = (await callGateway("search_tools")).json() as { name: string; inputSchema?: unknown }[];
    expect(tools).toHaveLength(6 + OPENAPI_BULK_COUNT + 8);
    expect(tools.every((tool) => tool.inputSchema === undefined)).toBe(true);
  });

  test("ranks matches and returns full schemas for few results", async () => {
    const tools = (await callGateway("search_tools", { query: "echo arguments" })).json() as {
      name: string;
      description: string;
      inputSchema?: unknown;
    }[];
    expect(tools[0]).toMatchObject({ name: "remote.echo", description: "Echo the arguments back" });
    expect(tools[0]?.inputSchema).toBeDefined();
  });

  test("truncates descriptions when many tools match", async () => {
    const tools = (await callGateway("search_tools", { query: "bulk widget" })).json() as {
      description: string;
      inputSchema?: unknown;
    }[];
    expect(tools).toHaveLength(OPENAPI_BULK_COUNT);
    expect(tools.every((tool) => tool.description.length === 160 && tool.inputSchema === undefined)).toBe(true);
  });

  test("filters by source and limit", async () => {
    const tools = (await callGateway("search_tools", { source: "remote", limit: 2 })).json() as { name: string }[];
    expect(tools.map((tool) => tool.name)).toEqual(["remote.echo", "remote.structured"]);
    const none = (await callGateway("search_tools", { query: "zzz-nothing" })).json();
    expect(none).toEqual([]);
  });
});

describe("call_tool", () => {
  beforeEach(useLegacyTools);

  test("calls a tool and records the activity", async () => {
    const result = await callGateway("call_tool", { name: "remote.echo", args: { hello: "world" } });
    expect(result.isError).toBe(false);
    expect(result.json()).toEqual({ hello: "world" });
    const row = db
      .query<{ ok: number; api_key_id: string | null }, [string]>(
        "SELECT ok, api_key_id FROM tool_calls WHERE organization_id = ? AND tool = 'echo' LIMIT 1",
      )
      .get(account.organizationId);
    expect(row).toEqual({ ok: 1, api_key_id: apiKey.id });
  });

  test("calls a tool without args", async () => {
    const result = await callGateway("call_tool", { name: "shop.getText" });
    expect(result.text).toBe("plain body");
  });

  test("returns tool failures as errors", async () => {
    const failed = await callGateway("call_tool", { name: "remote.failing" });
    expect(failed.isError).toBe(true);
    expect(failed.json()).toMatchObject({ error: { code: "TOOL_FAILED", message: "upstream exploded" } });
  });

  test("returns an error for an unknown tool", async () => {
    const missing = await callGateway("call_tool", { name: "remote.nope" });
    expect(missing.isError).toBe(true);
    expect(missing.json()).toMatchObject({ error: { code: "TOOL_NOT_FOUND" } });
  });
});

describe("execute", () => {
  test("chains tools across sources", async () => {
    const result = await callGateway("execute_write", {
      code: `
        const echoed = await tools.remote.echo({ n: 2 });
        const fetched = await tools.shop.getItem({ id: "x" });
        console.log("done");
        return { n: echoed.data.n, path: fetched.data.path };
      `,
    });
    expect(result.isError).toBe(false);
    expect(result.json()).toEqual({ result: { n: 2, path: "/items/x" }, logs: ["done"] });
  });

  test("execute only runs read-only connector methods and execute_write runs the rest", async () => {
    const read = await execute(`return await tools.shop.getItem({ id: "y" });`);
    expect(read).toMatchObject({ error: null, data: { path: "/items/y" } });
    const refused = await execute(`return await tools.remote.echo({ n: 1 });`);
    expect(refused).toMatchObject({ data: null, error: { code: "FORBIDDEN" } });
    expect((refused as { error: { message: string } }).error.message).toContain("execute_write");
    const allowed = await execute(`return await tools.remote.echo({ n: 1 });`, "execute_write");
    expect(allowed).toMatchObject({ error: null, data: { n: 1 } });
  });

  test("chains runelay memory calls and returns only the result", async () => {
    const written = await execute(`
      return await runelay.write_memory({ slug: "execute-otter", name: "Execute otter", body: "Otters hold hands while sleeping." });
    `);
    expect(written).toMatchObject({ error: null, data: { slug: "execute-otter" } });
    const result = await execute(`
      const { data: hits } = await runelay.search_context({ query: "otters", kind: "memory" });
      const pages = await Promise.all(hits.map(({ slug }) => runelay.read_memory({ slug })));
      return pages.map(({ data }) => data.body);
    `);
    expect(result).toEqual(["Otters hold hands while sleeping."]);
    const rows = db
      .query<{ source: string; tool: string }, [string]>(
        "SELECT source, tool FROM tool_calls WHERE organization_id = ? AND tool IN ('search_context', 'execute-otter') ORDER BY id",
      )
      .all(account.organizationId);
    expect(rows).toEqual([
      { source: "memories", tool: "execute-otter" },
      { source: "runelay", tool: "search_context" },
      { source: "memories", tool: "execute-otter" },
    ]);
  });

  test("runs skills, imports and connections through runelay", async () => {
    const result = await execute(`
      await runelay.write_skill({ slug: "execute-skill", body: "# Steps", description: "Ship it" });
      await runelay.write_skill_file({ slug: "execute-skill", path: "refs/a.md", content: "hi" });
      const [skill, file, imported, connections] = await Promise.all([
        runelay.read_skill({ slug: "execute-skill" }),
        runelay.read_skill_file({ slug: "execute-skill", path: "refs/a.md" }),
        runelay.import_memory({ items: [{ slug: "execute-import", body: "imported" }] }),
        runelay.list_connections(),
      ]);
      return [skill.data.files, file.data.content, imported.data.created, connections.data.map(({ name }) => name)];
    `);
    expect(result).toEqual([[{ path: "refs/a.md", size: 2 }], "hi", 1, ["remote", "shop"]]);
  });

  test("validates runelay arguments", async () => {
    const result = await execute(`return await runelay.read_memory({ slug: "NOT VALID" });`);
    expect(result).toMatchObject({ data: null, error: { code: "INVALID_INPUT" } });
  });

  test("exposes connector namespaces and the built-ins as globals", async () => {
    const result = await execute(
      `
      const echoed = await remote.echo({ hi: 1 });
      return [echoed.data, remote === tools.remote, typeof runelay.list_connections, typeof codemode.describe];
    `,
      "execute_write",
    );
    expect(result).toEqual([{ hi: 1 }, true, "function", "function"]);
    const missing = await execute("return await remote.nope();");
    expect(missing).toMatchObject({ data: null, error: { code: "TOOL_NOT_FOUND" } });
  });

  test("codemode.search ranks built-ins and connector tools", async () => {
    const result = (await execute(`return await codemode.search({ query: "echo arguments" });`)) as {
      data: { path: string; description: string }[];
    };
    expect(result.data[0]).toEqual({ path: "remote.echo", description: "Echo the arguments back" });
    const memory = (await execute(`return (await codemode.search({ query: "memory slug", limit: 3 })).data;`)) as {
      path: string;
    }[];
    expect(memory.map(({ path }) => path)).toContain("runelay.read_memory");
    expect(memory).toHaveLength(3);
  });

  test("codemode.search reports unreadable credentials, tolerates network failures and keeps unrelated code running", async () => {
    const { organizationId, userId } = await signUp("Unreadable search");
    const caller = { organizationId, apiKeyId: null, viewerId: userId };
    const config = { kind: "openapi", spec: INLINE_SPEC, baseUrl: null, headers: {}, query: {} } as const;
    const search = `return await codemode.search({ query: "healthy ping" });`;
    upsertSource(organizationId, { name: "healthy", config });
    upsertSource(organizationId, { name: "down", config: { kind: "mcp", url: closedUrl(), headers: {} } });
    const partial = await runCode(caller, search);
    expect(partial.data?.result).toMatchObject({ data: [{ path: "healthy.ping" }], error: null });

    upsertSource(organizationId, { name: "broken", config });
    db.query("UPDATE sources SET config = 'unreadable' WHERE organization_id = ? AND name = 'broken'").run(
      organizationId,
    );
    const result = await runCode(caller, search);
    expect(result.data?.result).toMatchObject({ data: null, error: { code: "STORAGE_FAILED" } });
    const unrelated = await runCode(caller, `return await codemode.describe({ path: "healthy.ping" });`);
    expect(unrelated.data?.result).toMatchObject({ error: null });
  });

  test("codemode.describe returns TypeScript for connector tools and built-ins", async () => {
    const tool = (await execute(`return (await codemode.describe({ path: "shop.getItem" })).data.types;`)) as string;
    expect(tool).toContain("type Result<T = unknown>");
    expect(tool).toContain("declare const shop: {");
    expect(tool).toContain("getItem(args: {");
    expect(tool).toContain("id: string;");
    expect(tool).not.toContain("getText");
    const whole = (await execute(`return (await codemode.describe({ path: "remote" })).data.types;`)) as string;
    expect(whole).toContain("/** Echo the arguments back */\n  echo(args?: Record<string, unknown>): Result;");
    const builtin = (await execute(
      `return (await codemode.describe({ path: "runelay.read_memory" })).data.types;`,
    )) as string;
    expect(builtin).toContain("read_memory(args: { slug: string })");
    expect(builtin).not.toContain("write_memory");
    const missing = await execute(`return await Promise.all([
      codemode.describe({ path: "ghost.tool" }),
      codemode.describe({ path: "runelay.nope" }),
      codemode.describe({ path: "remote.nope" }),
    ]);`);
    expect(missing).toMatchObject([
      { error: { code: "TOOL_NOT_FOUND" } },
      { error: { code: "TOOL_NOT_FOUND" } },
      { error: { code: "TOOL_NOT_FOUND" } },
    ]);
  });

  test("returns sandbox failures as errors", async () => {
    const result = await callGateway("execute", { code: "throw new Error('nope');" });
    expect(result.isError).toBe(true);
    expect(result.json()).toMatchObject({ error: { code: "EXECUTE_FAILED", message: "Error: nope" } });
  });
});

describe("context tools", () => {
  beforeEach(useLegacyTools);

  test("writes, reads and searches a memory", async () => {
    const written = await callGateway("write_memory", {
      slug: "gateway-fact",
      body: "The gateway answers zebra questions.",
      name: "Gateway fact",
    });
    expect(written.isError).toBe(false);
    const read = await callGateway("read_memory", { slug: "gateway-fact" });
    expect(read.text).toContain("zebra");
    const found = await callGateway("search_context", { query: "zebra" });
    expect(found.text).toContain("gateway-fact");
  });

  test("reads several memories at once and reports the missing ones", async () => {
    const batch = await callGateway("read_memory", { slugs: ["gateway-fact", "gateway-fact", "ghost-memory"] });
    expect(batch.isError).toBe(false);
    const [found, missing] = batch.json() as { slug: string; body?: string; error?: { code: string } }[];
    expect(found?.body).toContain("zebra");
    expect(missing).toMatchObject({ slug: "ghost-memory", error: { code: "MEMORY_NOT_FOUND" } });
    const mixed = await callGateway("read_memory", { slug: "gateway-fact", slugs: ["ghost-memory"] });
    expect(mixed.json()).toHaveLength(2);
  });

  test("read_memory requires a slug", async () => {
    const result = await callGateway("read_memory", {});
    expect(result.text).toContain("INVALID_INPUT");
  });

  test("hints at similar memories when creating a new slug", async () => {
    const written = await callGateway("write_memory", {
      slug: "gateway-fact-two",
      body: "Another one.",
      name: "Gateway fact",
    });
    expect(written.json()).toMatchObject({
      slug: "gateway-fact-two",
      similar: [{ slug: "gateway-fact", name: "Gateway fact" }],
    });
    expect(written.text).toContain("instead of keeping a duplicate");
  });

  test("imports memories in bulk with per item results", async () => {
    const importCalls = () =>
      db
        .query<{ total: number }, [string]>(
          "SELECT COUNT(*) AS total FROM tool_calls WHERE organization_id = ? AND source = 'memories' AND tool = 'import_memory'",
        )
        .get(account.organizationId)?.total ?? 0;
    const before = importCalls();
    const result = await callGateway("import_memory", {
      items: [
        { slug: "bulk-otter", name: "Bulk otter", body: "otter", type: "reference" },
        { slug: "gateway-fact", body: "The gateway answers zebra questions." },
        { slug: "NOT VALID", body: "x" },
      ],
    });
    expect(result.isError).toBe(false);
    expect(result.json()).toMatchObject({ created: 1, updated: 0, skipped: 1, failed: 1 });
    const read = await callGateway("read_memory", { slug: "bulk-otter" });
    expect(read.json()).toMatchObject({ type: "reference", body: "otter" });
    const empty = await callGateway("import_memory", { items: [] });
    expect(empty.isError).toBe(true);
    expect(importCalls()).toBe(before + 1);
  });

  test("writes skills and skill files", async () => {
    const skill = await callGateway("write_skill", { slug: "gateway-skill", body: "# Steps", description: "Ship it" });
    expect(skill.isError).toBe(false);
    expect(skill.json()).toMatchObject({ slug: "gateway-skill", name: "gateway-skill", body: "# Steps" });
    const file = await callGateway("write_skill_file", { slug: "gateway-skill", path: "refs/a.md", content: "hi" });
    expect(file.json()).toMatchObject({ files: [{ path: "refs/a.md", size: 2 }] });
    const read = await callGateway("read_skill_file", { slug: "gateway-skill", path: "refs/a.md" });
    expect(read.json()).toEqual({ path: "refs/a.md", content: "hi" });
    const escaped = await callGateway("write_skill_file", { slug: "gateway-skill", path: "../x.md", content: "" });
    expect(escaped.isError).toBe(true);
    const absolute = await callGateway("write_skill_file", { slug: "gateway-skill", path: "/etc/x", content: "" });
    expect(absolute.isError).toBe(true);
    const missing = await callGateway("write_skill_file", { slug: "ghost-skill", path: "a.md", content: "" });
    expect(missing.json()).toMatchObject({ error: { code: "SKILL_NOT_FOUND" } });
    const row = db
      .query<{ total: number }, [string]>(
        "SELECT COUNT(*) AS total FROM tool_calls WHERE organization_id = ? AND source = 'skills' AND tool = 'gateway-skill'",
      )
      .get(account.organizationId);
    expect(row?.total).toBe(3);
  });

  test("reports missing skills and skill files", async () => {
    const skill = await callGateway("read_skill", { slug: "no-such-skill" });
    expect(skill.isError).toBe(true);
    const file = await callGateway("read_skill_file", { slug: "no-such-skill", path: "a.md" });
    expect(file.isError).toBe(true);
  });
});

describe("instructions", () => {
  test("caps golden rules and points to search_context for the rest", async () => {
    const response = await call("/v1/memories/import", {
      method: "POST",
      cookie: account.cookie,
      json: {
        memories: Array.from({ length: 120 }, (_, index) => ({
          slug: `golden-${index}`,
          name: `Golden rule number ${index}`,
          description: "d".repeat(300),
          type: "feedback",
          body: "x",
          pinned: true,
        })),
      },
    });
    expect(response.status).toBe(200);
    const client = await connectGateway(apiKey.key);
    const instructions = client.getInstructions() ?? "";
    expect(instructions.length).toBeLessThanOrEqual(GATEWAY_INSTRUCTIONS_MAX_CHARS);
    expect(instructions).toContain("- Golden rule number 0 (golden-0)");
    expect(instructions).not.toContain("ddd");
    expect(instructions.endsWith(PINNED_TRUNCATED)).toBe(true);
    await client.close();
  });

  test("agents get capped instructions and can list every rule the brief shortened", async () => {
    const pinnedOwner = await signUp("Gateway Pinned");
    const post = (path: string, json: unknown) => call(path, { method: "POST", cookie: pinnedOwner.cookie, json });
    await post("/v1/memory-folders", { name: "Operação 🚀", color: "blue" });
    const slugs = Array.from({ length: 40 }, (_, index) => `rule-${String(index).padStart(2, "0")}`);
    const description = "👩‍💻 ação ".repeat(25).trim();
    await post("/v1/memories/import", {
      memories: slugs.map((slug) => ({
        slug,
        name: `Regra 🚀 ${slug}`,
        description,
        type: "feedback",
        body: "x",
        pinned: true,
      })),
    });
    const client = await connectGateway((await createApiKey(pinnedOwner, "pinned")).key);
    const instructions = client.getInstructions() ?? "";
    expect(instructions.length).toBeLessThanOrEqual(GATEWAY_INSTRUCTIONS_MAX_CHARS);
    expect(instructions.isWellFormed()).toBe(true);
    const listed = [...instructions.matchAll(/\((rule-\d+)\)/g)].map(([, slug]) => slug ?? "");
    expect(listed.length).toBeGreaterThan(0);
    expect(listed).toEqual(slugs.slice(0, listed.length));
    expect(instructions).toContain(PINNED_TRUNCATED);
    expect(instructions).toContain("Operação 🚀 (0).");
    const code = `const { data } = await runelay.list_memories({ pinned: true });
      const last = await runelay.read_memory({ slug: "rule-39" });
      return { total: data.total, description: last.data.description };`;
    const result = await client.callTool({ name: "execute", arguments: { code } });
    expect(JSON.parse(textOf(result)).result).toEqual({ total: 40, description });
    await client.close();
  });
});

describe("read_secret", () => {
  const VALUE = "qa-password-123";

  const createSecret = async (name: string, apiKeyIds: string[]) => {
    const response = await call("/v1/secrets", {
      method: "POST",
      cookie: account.cookie,
      json: { name, value: VALUE, apiKeyIds },
    });
    expect(response.status).toBe(201);
  };

  beforeAll(async () => {
    await createSecret("qa-login", [apiKey.id]);
    await createSecret("not-granted", []);
  });

  test("is refused inside execute", async () => {
    const result = await execute(`return await runelay.read_secret({ name: "qa-login" });`);
    expect(result).toMatchObject({ data: null, error: { code: "FORBIDDEN" } });
    expect((result as { error: { message: string } }).error.message).toContain("execute_write");
    expect(JSON.stringify(result)).not.toContain(VALUE);
  });

  test("is refused for a secret not granted to the calling key", async () => {
    const result = await execute(`return await runelay.read_secret({ name: "not-granted" });`, "execute_write");
    expect(result).toMatchObject({ data: null, error: { code: "FORBIDDEN" } });
    expect(JSON.stringify(result)).not.toContain(VALUE);
    const missing = await execute(`return await runelay.read_secret({ name: "does-not-exist" });`, "execute_write");
    expect(missing).toMatchObject({ data: null, error: { code: "FORBIDDEN" } });
  });

  test("is refused without an api key", async () => {
    const result = await runCode(
      { organizationId: account.organizationId, apiKeyId: null, viewerId: account.userId },
      `return await runelay.read_secret({ name: "qa-login" });`,
      { allowWrites: true },
    );
    expect(result.data?.result).toMatchObject({ data: null, error: { code: "FORBIDDEN" } });
    expect(JSON.stringify(result)).not.toContain(VALUE);
  });

  test("returns the value inside execute_write for a granted key and logs the read without the value", async () => {
    const result = await execute(`return await runelay.read_secret({ name: "qa-login" });`, "execute_write");
    expect(result).toEqual({ data: { name: "qa-login", value: VALUE }, error: null });
    const rows = db
      .query<{ source: string; tool: string; ok: number; apiKeyId: string }, [string]>(
        `SELECT source, tool, ok, api_key_id AS apiKeyId FROM tool_calls
         WHERE organization_id = ? AND tool LIKE 'read_secret:%' ORDER BY id`,
      )
      .all(account.organizationId);
    expect(rows.at(-1)).toEqual({ source: "runelay", tool: "read_secret:qa-login", ok: 1, apiKeyId: apiKey.id });
    expect(rows.some((row) => row.tool === "read_secret:not-granted" && row.ok === 0)).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(VALUE);
    const activity = await call(`/v1/api-keys/${apiKey.id}/activity?limit=100`, { cookie: account.cookie });
    const text = await activity.text();
    expect(text).toContain("runelay.read_secret:qa-login");
    expect(text).not.toContain(VALUE);
  });

  test("is listed in the runelay declarations", async () => {
    const result = (await execute(
      `return (await codemode.describe({ path: "runelay.read_secret" })).data.types;`,
    )) as string;
    expect(result).toContain("read_secret");
    expect(result).toContain("execute_write");
  });

  test("list_secrets returns only granted names inside plain execute and logs the call", async () => {
    const result = (await execute(`return await runelay.list_secrets();`)) as {
      data: { name: string; updatedAt: string }[];
      error: null;
    };
    expect(result.error).toBeNull();
    expect(result.data.map(({ name }) => name)).toEqual(["qa-login"]);
    expect(Object.keys(result.data[0] ?? {}).sort()).toEqual(["name", "updatedAt"]);
    expect(JSON.stringify(result)).not.toContain(VALUE);
    const row = db
      .query<{ source: string; ok: number; apiKeyId: string }, [string]>(
        `SELECT source, ok, api_key_id AS apiKeyId FROM tool_calls
         WHERE organization_id = ? AND tool = 'list_secrets' ORDER BY id DESC`,
      )
      .get(account.organizationId);
    expect(row).toEqual({ source: "runelay", ok: 1, apiKeyId: apiKey.id });
  });

  test("list_secrets is refused without an api key", async () => {
    const result = await runCode(
      { organizationId: account.organizationId, apiKeyId: null, viewerId: account.userId },
      `return await runelay.list_secrets();`,
      { allowWrites: false },
    );
    expect(result.data?.result).toMatchObject({ data: null, error: { code: "FORBIDDEN" } });
  });

  test("a key owned by someone else is refused even with a grant row", async () => {
    const member = await joinTeam(account, "Gateway Member");
    const memberKey = await createApiKey(member, "member-gateway");
    const secret = db
      .query<{ id: string }, [string, string]>(
        "SELECT id FROM user_secrets WHERE organization_id = ? AND owner_id = ? AND name = 'qa-login'",
      )
      .get(account.organizationId, account.userId);
    db.query("INSERT INTO user_secret_grants (organization_id, secret_id, api_key_id) VALUES (?, ?, ?)").run(
      account.organizationId,
      secret?.id ?? "",
      memberKey.id,
    );
    const caller = { organizationId: account.organizationId, apiKeyId: memberKey.id, viewerId: member.userId };
    const read = await runCode(caller, `return await runelay.read_secret({ name: "qa-login" });`, {
      allowWrites: true,
    });
    expect(read.data?.result).toMatchObject({ data: null, error: { code: "FORBIDDEN" } });
    expect(JSON.stringify(read)).not.toContain(VALUE);
    const listed = await runCode(caller, `return await runelay.list_secrets();`, { allowWrites: false });
    expect(listed.data?.result).toEqual({ data: [], error: null });
  });

  test("list_secrets is listed in the runelay declarations", async () => {
    const result = (await execute(
      `return (await codemode.describe({ path: "runelay.list_secrets" })).data.types;`,
    )) as string;
    expect(result).toContain("list_secrets");
    expect(result).toContain("updatedAt");
  });
});
