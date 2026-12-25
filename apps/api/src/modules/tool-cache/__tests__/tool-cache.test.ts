import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type ActivityCallView, fail, ok, type Page, type Result, type SourceView } from "@runelay/shared";
import { db } from "@/db/connection";
import type { Tool, ToolArgs } from "@/modules/connectors/types/connector.types";
import { callTrackedTool } from "@/modules/gateway/services/tool-call.service";
import type { GatewayCaller } from "@/modules/gateway/types/gateway.types";
import { TOOL_CACHE_MAX_BYTES, TOOL_CACHE_MAX_ROWS } from "@/modules/tool-cache/constants/tool-cache.constants";
import { body, call, signUp, type TestAccount } from "../../../../test/helpers";

const EMPTY_SPEC = '{"openapi":"3.0.0","paths":{}}';

let owner: TestAccount;

const fakeTool = (
  source: string,
  name: string,
  { readOnly = true, respond = (): Result<unknown> => ok({ items: [1, 2, 3] }) } = {},
) => {
  const received: ToolArgs[] = [];
  const tool: Tool = {
    name,
    source,
    description: "",
    inputSchema: { type: "object" },
    readOnly,
    call: async (args) => {
      received.push(args);
      return respond();
    },
  };
  return { tool, received };
};

const callerOf = (account: TestAccount, viewerId: string | null = account.userId): GatewayCaller => ({
  organizationId: account.organizationId,
  apiKeyId: null,
  viewerId,
});

const createSource = (name: string, extra: Record<string, unknown> = {}) =>
  call("/v1/sources", {
    method: "POST",
    cookie: owner.cookie,
    json: { name, config: { kind: "openapi", spec: EMPTY_SPEC }, ...extra },
  });

const patchSource = (name: string, json: Record<string, unknown>) =>
  call(`/v1/sources/${name}`, { method: "PATCH", cookie: owner.cookie, json });

const cacheRows = (source: string) =>
  db
    .query<{ total: number }, [string, string]>(
      "SELECT COUNT(*) AS total FROM tool_cache WHERE organization_id = ? AND source = ?",
    )
    .get(owner.organizationId, source)?.total ?? 0;

const lastCall = (tool: string) =>
  db
    .query<{ ok: number; cached: number | null }, [string, string]>(
      "SELECT ok, cached FROM tool_calls WHERE organization_id = ? AND tool = ? ORDER BY id DESC LIMIT 1",
    )
    .get(owner.organizationId, tool);

beforeAll(async () => {
  owner = await signUp("Cache");
  await createSource("cached_api", { cacheTtlSeconds: 300 });
  await createSource("plain_api");
});

beforeEach(() => {
  db.query("DELETE FROM tool_cache WHERE organization_id = ?").run(owner.organizationId);
  db.query("DELETE FROM tool_policies WHERE organization_id = ?").run(owner.organizationId);
});

describe("cache setting", () => {
  test("is exposed on the view and defaults to off", async () => {
    const listed = await body<SourceView[]>(await call("/v1/sources", { cookie: owner.cookie }));
    const ttlOf = (name: string) => listed.data.find((view) => view.name === name)?.cacheTtlSeconds;
    expect(ttlOf("cached_api")).toBe(300);
    expect(ttlOf("plain_api")).toBe(0);
  });

  test("rejects values outside the allowed list", async () => {
    const created = await createSource("bad_ttl", { cacheTtlSeconds: 61 });
    expect(created.status).toBe(400);
    expect((await body(created)).error?.code).toBe("INVALID_INPUT");
    const patched = await patchSource("cached_api", { cacheTtlSeconds: 120 });
    expect(patched.status).toBe(400);
    expect((await body(patched)).error?.code).toBe("INVALID_INPUT");
  });

  test("is updated through the connection update and can be turned off", async () => {
    const on = await body<SourceView>(await patchSource("plain_api", { cacheTtlSeconds: 3600 }));
    expect(on.data.cacheTtlSeconds).toBe(3600);
    const off = await body<SourceView>(await patchSource("plain_api", { cacheTtlSeconds: 0 }));
    expect(off.data.cacheTtlSeconds).toBe(0);
  });
});

describe("cached reads", () => {
  test("serves identical reads from the cache and marks the activity row", async () => {
    const { tool, received } = fakeTool("cached_api", "list_issues");
    const first = await callTrackedTool(callerOf(owner), tool, { state: "open", page: 1 });
    expect(lastCall("list_issues")?.cached).toBeNull();
    const second = await callTrackedTool(callerOf(owner), tool, { page: 1, state: "open" });
    expect(received).toHaveLength(1);
    expect(second).toEqual(first);
    expect(lastCall("list_issues")).toEqual({ ok: 1, cached: 1 });
    const page = await body<Page<ActivityCallView>>(
      await call("/v1/activity/calls?query=list_issues", { cookie: owner.cookie }),
    );
    expect(page.data.items.map((item) => item.cached)).toEqual([true, false]);
    await callTrackedTool(callerOf(owner), tool, { state: "closed" });
    expect(received).toHaveLength(2);
  });

  test("keeps viewers apart", async () => {
    const { tool, received } = fakeTool("cached_api", "read_doc");
    await callTrackedTool(callerOf(owner), tool, { id: "a" });
    await callTrackedTool(callerOf(owner, "someone-else"), tool, { id: "a" });
    await callTrackedTool(callerOf(owner, null), tool, { id: "a" });
    expect(received).toHaveLength(3);
    await callTrackedTool(callerOf(owner, null), tool, { id: "a" });
    expect(received).toHaveLength(3);
  });

  test("ignores expired rows", async () => {
    const { tool, received } = fakeTool("cached_api", "read_doc");
    await callTrackedTool(callerOf(owner), tool, { id: "b" });
    db.query("UPDATE tool_cache SET expires_at = '2000-01-01T00:00:00.000Z' WHERE organization_id = ?").run(
      owner.organizationId,
    );
    await callTrackedTool(callerOf(owner), tool, { id: "b" });
    expect(received).toHaveLength(2);
  });

  test("stores results without data as null", async () => {
    const { tool, received } = fakeTool("cached_api", "ping", { respond: () => ok(undefined) });
    await callTrackedTool(callerOf(owner), tool, {});
    const hit = await callTrackedTool(callerOf(owner), tool, {});
    expect(received).toHaveLength(1);
    expect(hit).toEqual(ok(null));
  });

  test("does nothing on connections with the cache off", async () => {
    const { tool, received } = fakeTool("plain_api", "list_issues");
    await callTrackedTool(callerOf(owner), tool, {});
    await callTrackedTool(callerOf(owner), tool, {});
    expect(received).toHaveLength(2);
    expect(cacheRows("plain_api")).toBe(0);
  });
});

describe("what is never cached", () => {
  test("write tools", async () => {
    const { tool, received } = fakeTool("cached_api", "create_issue", { readOnly: false });
    await callTrackedTool(callerOf(owner), tool, { title: "x" });
    await callTrackedTool(callerOf(owner), tool, { title: "x" });
    expect(received).toHaveLength(2);
    expect(cacheRows("cached_api")).toBe(0);
  });

  test("errors", async () => {
    const { tool, received } = fakeTool("cached_api", "list_issues", { respond: () => fail("UPSTREAM_FAILED") });
    await callTrackedTool(callerOf(owner), tool, {});
    await callTrackedTool(callerOf(owner), tool, {});
    expect(received).toHaveLength(2);
    expect(cacheRows("cached_api")).toBe(0);
  });

  test("results larger than the size limit", async () => {
    const big = "x".repeat(TOOL_CACHE_MAX_BYTES);
    const { tool, received } = fakeTool("cached_api", "export", { respond: () => ok({ big }) });
    await callTrackedTool(callerOf(owner), tool, {});
    await callTrackedTool(callerOf(owner), tool, {});
    expect(received).toHaveLength(2);
    expect(cacheRows("cached_api")).toBe(0);
  });

  test("calls blocked by a policy", async () => {
    const { tool, received } = fakeTool("cached_api", "list_secrets");
    await callTrackedTool(callerOf(owner), tool, {});
    expect(cacheRows("cached_api")).toBe(1);
    const policy = await call("/v1/policies", {
      method: "POST",
      cookie: owner.cookie,
      json: { name: "No secrets", source: "cached_api", tool: "list_secrets", action: "deny" },
    });
    expect(policy.status).toBe(201);
    const blocked = await callTrackedTool(callerOf(owner), tool, {});
    expect(blocked.error?.code).toBe("FORBIDDEN");
    expect(received).toHaveLength(1);
    expect(lastCall("list_secrets")).toEqual({ ok: 0, cached: null });
  });
});

describe("invalidation", () => {
  test("a successful write clears the connection's reads", async () => {
    const read = fakeTool("cached_api", "list_issues");
    await callTrackedTool(callerOf(owner), read.tool, {});
    const failedWrite = fakeTool("cached_api", "create_issue", { readOnly: false, respond: () => fail("FORBIDDEN") });
    await callTrackedTool(callerOf(owner), failedWrite.tool, {});
    expect(cacheRows("cached_api")).toBe(1);
    const write = fakeTool("cached_api", "create_issue", { readOnly: false });
    await callTrackedTool(callerOf(owner), write.tool, {});
    expect(cacheRows("cached_api")).toBe(0);
  });

  test("updating, reconnecting and deleting the connection clear its rows", async () => {
    await createSource("short_lived", { cacheTtlSeconds: 60 });
    const read = fakeTool("short_lived", "list_issues");
    await callTrackedTool(callerOf(owner), read.tool, {});
    expect(cacheRows("short_lived")).toBe(1);
    await patchSource("short_lived", { enabled: true });
    expect(cacheRows("short_lived")).toBe(0);
    await callTrackedTool(callerOf(owner), read.tool, {});
    await call("/v1/sources/short_lived/test", { method: "POST", cookie: owner.cookie });
    expect(cacheRows("short_lived")).toBe(0);
    await callTrackedTool(callerOf(owner), read.tool, {});
    await call("/v1/sources/short_lived", { method: "DELETE", cookie: owner.cookie });
    expect(cacheRows("short_lived")).toBe(0);
  });
});

describe("housekeeping", () => {
  test("drops expired rows and evicts the oldest insertion when timestamps tie at the row cap", async () => {
    const insert = db.query(
      `INSERT INTO tool_cache (organization_id, key, source, tool, value, expires_at, created_at)
       VALUES (?, ?, 'cached_api', 'old', 'null', ?, ?)`,
    );
    db.transaction(() => {
      insert.run(owner.organizationId, "expired", "2000-01-01T00:00:00.000Z", "2000-01-01T00:00:00.000Z");
      for (let index = 0; index < TOOL_CACHE_MAX_ROWS; index++) {
        const createdAt = index === 1 || index === 2 ? "2001-01-01T00:00:00.000Z" : "2002-01-01T00:00:00.000Z";
        insert.run(owner.organizationId, `old-${index}`, "2999-01-01T00:00:00.000Z", createdAt);
      }
    })();
    const { tool } = fakeTool("cached_api", "list_issues");
    await callTrackedTool(callerOf(owner), tool, { fresh: true });
    expect(cacheRows("cached_api")).toBe(TOOL_CACHE_MAX_ROWS);
    const keys = db
      .query<{ key: string }, [string]>("SELECT key FROM tool_cache WHERE organization_id = ? AND key LIKE 'old-%'")
      .all(owner.organizationId)
      .map((row) => row.key);
    expect(keys).toContain("old-0");
    expect(keys).not.toContain("old-1");
    expect(keys).toContain("old-2");
    const expired = db
      .query<{ key: string }, [string]>("SELECT key FROM tool_cache WHERE organization_id = ? AND key = 'expired'")
      .get(owner.organizationId);
    expect(expired).toBeNull();
  });
});
