import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import type { ActivityUsageView, Page } from "@runelay/shared";
import { env } from "@/config/env";
import { db } from "@/db/connection";
import { MIGRATIONS } from "@/db/schema";
import { recordToolCall } from "@/modules/activity/repositories/activity.repository";
import { listUsageRows, recordAgentOutput } from "@/modules/activity/repositories/usage.repository";
import { deleteOrganizationRows } from "@/modules/auth/repositories/membership.repository";
import { updateSourceOwner, upsertSource } from "@/modules/sources/repositories/source.repository";
import { createAccount } from "../../../../test/account-helpers";
import { withQueryFault, withQueryFaultAsync } from "../../../../test/db-fault-helpers";
import { connectGateway, textOf } from "../../../../test/gateway-helpers";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { joinTeam } from "../../../../test/team-helpers";

const enableExecute = env.RUNELAY_ENABLE_EXECUTE;

let owner: TestAccount;
let teammate: TestAccount;
let ownerKey: { id: string; key: string };
let teammateKey: { id: string; key: string };
let deletedKey: { id: string; key: string };

interface SeedOptions {
  keyId?: string | null;
  userId?: string | null;
  source?: string;
  ok?: boolean;
  daysAgo?: number;
  times?: number;
}

const seed = (
  organizationId: string,
  { keyId = null, userId = null, source = "linear", ok = true, daysAgo = 0, times = 1 }: SeedOptions,
) => {
  for (let index = 0; index < times; index += 1) {
    const inserted = recordToolCall({
      organizationId,
      apiKeyId: keyId,
      callerUserId: userId,
      source,
      tool: "search",
      ok,
      durationMs: 1,
    });
    if (inserted.error) throw new Error(inserted.error.message);
    db.query("UPDATE tool_calls SET created_at = ? WHERE id = ?").run(
      new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
      inserted.data.lastInsertRowid,
    );
  }
};

const usageOf = async (account: { cookie?: string; bearer?: string }, query = "") =>
  body<Page<ActivityUsageView>>(
    await call(`/v1/activity/usage${query}`, { cookie: account.cookie, bearer: account.bearer }),
  );

const outputOf = (organizationId: string) =>
  db
    .query<{ day: string; keyId: string; userId: string; responses: number; chars: number }, [string]>(
      `SELECT day, api_key_id AS keyId, user_id AS userId, responses, chars
       FROM agent_output_usage WHERE organization_id = ?`,
    )
    .all(organizationId);

beforeAll(async () => {
  owner = await signUp("Usage Owner");
  teammate = await joinTeam(owner, "Usage Teammate");
  ownerKey = await createApiKey(owner, "Claude Code");
  deletedKey = await createApiKey(owner, "Old laptop");
  teammateKey = await createApiKey(teammate, "Codex");
  const { organizationId, userId } = owner;
  upsertSource(organizationId, { name: "linear", config: { kind: "google", services: ["docs"] } });
  upsertSource(organizationId, { name: "gmail_owner", config: { kind: "google", services: ["gmail"] } });
  updateSourceOwner({ organizationId, name: "gmail_owner" }, userId);
  upsertSource(organizationId, { name: "gmail_teammate", config: { kind: "google", services: ["gmail"] } });
  updateSourceOwner({ organizationId, name: "gmail_teammate" }, teammate.userId);
  seed(organizationId, { keyId: ownerKey.id, userId, times: 3 });
  seed(organizationId, { keyId: ownerKey.id, userId, daysAgo: 7, times: 2 });
  seed(organizationId, { keyId: teammateKey.id, userId: teammate.userId, ok: false, times: 2 });
  seed(organizationId, { keyId: teammateKey.id, userId: teammate.userId, source: "gmail_teammate", times: 5 });
  seed(organizationId, { keyId: deletedKey.id, userId });
  seed(organizationId, {});
  recordAgentOutput({ organizationId, apiKeyId: teammateKey.id, userId: teammate.userId, chars: 4 });
  recordAgentOutput({ organizationId, apiKeyId: teammateKey.id, userId: teammate.userId, chars: 5 });
  await call(`/v1/api-keys/${deletedKey.id}`, { method: "DELETE", cookie: owner.cookie });
});

afterEach(() => {
  env.RUNELAY_ENABLE_EXECUTE = enableExecute;
});

describe("usage by agent", () => {
  test("a manager sees every agent, without the private connections of others", async () => {
    const { data } = await usageOf(owner, "?days=7");
    expect(data.total).toBe(4);
    expect(data.nextCursor).toBeNull();
    expect(data.items[0]).toEqual({
      id: ownerKey.id,
      name: "Claude Code",
      image: null,
      calls: 3,
      errors: 0,
      errorRate: 0,
      changePercent: 50,
      estimatedTokens: null,
      lastUsedAt: expect.any(String),
    });
    expect(data.items[1]).toMatchObject({
      id: teammateKey.id,
      name: "Codex",
      calls: 2,
      errors: 2,
      errorRate: 1,
      changePercent: null,
      estimatedTokens: 3,
    });
  });

  test("keeps the id of a deleted key and groups calls without a key", async () => {
    const { data } = await usageOf(owner, "?days=7");
    expect(data.items.find((item) => item.id === deletedKey.id)).toMatchObject({ name: null, calls: 1 });
    expect(data.items.find((item) => item.id === null)).toMatchObject({ name: null, calls: 1 });
  });

  test("sorts by errors and by tokens in the database", async () => {
    expect((await usageOf(owner, "?days=7&sort=errors&limit=1")).data.items[0]?.id).toBe(teammateKey.id);
    const byTokens = await usageOf(owner, "?days=7&sort=tokens&limit=2");
    expect(byTokens.data.items.map((item) => item.id)).toEqual([teammateKey.id, ownerKey.id]);
  });

  test("sorts errors by rate, then by count, and sorts by last use", async () => {
    const account = await createAccount("Usage Order");
    const { organizationId, userId } = account;
    const busy = await createApiKey(account, "Busy");
    const broken = await createApiKey(account, "Broken");
    const failing = await createApiKey(account, "Failing");
    seed(organizationId, { keyId: busy.id, userId, daysAgo: 1, times: 7 });
    seed(organizationId, { keyId: busy.id, userId, daysAgo: 1, ok: false, times: 3 });
    seed(organizationId, { keyId: broken.id, userId, daysAgo: 2, ok: false });
    seed(organizationId, { keyId: failing.id, userId, daysAgo: 3, ok: false, times: 2 });
    const idsBy = async (sort: string) =>
      (await usageOf(account, `?days=7&sort=${sort}`)).data.items.map((item) => item.id);
    expect(await idsBy("errors")).toEqual([failing.id, broken.id, busy.id]);
    expect(await idsBy("lastUsed")).toEqual([busy.id, broken.id, failing.id]);
  });

  test("pages without repeating rows", async () => {
    const first = await usageOf(owner, "?days=7&limit=3");
    expect(first.data.items).toHaveLength(3);
    expect(first.data.total).toBe(4);
    expect(first.data.nextCursor).toBe(3);
    const second = await usageOf(owner, "?days=7&limit=3&cursor=3");
    expect(second.data.items).toHaveLength(1);
    expect(second.data.nextCursor).toBeNull();
    const ids = [...first.data.items, ...second.data.items].map((item) => item.id);
    expect(new Set(ids).size).toBe(4);
    const beyond = await usageOf(owner, "?days=7&limit=3&cursor=50");
    expect(beyond.data).toEqual({ items: [], total: 4, nextCursor: null });
  });

  test("searches by name", async () => {
    expect((await usageOf(owner, "?query=claude")).data.items.map((item) => item.id)).toEqual([ownerKey.id]);
    expect((await usageOf(owner, "?query=50%25_")).data.total).toBe(0);
  });

  test("a member sees only their own agents, including their private connections", async () => {
    const { data } = await usageOf(teammate, "?days=7");
    expect(data.items.map((item) => [item.id, item.calls])).toEqual([[teammateKey.id, 7]]);
    const byKey = await usageOf({ bearer: teammateKey.key }, "?days=7");
    expect(byKey.data.items.map((item) => item.id)).toEqual([teammateKey.id]);
  });

  test("a principal without a user sees only its own key", () => {
    const listed = listUsageRows(
      { organizationId: owner.organizationId, viewerId: null, apiKeyId: ownerKey.id, seesEveryone: false },
      { cursor: 0, limit: 10, days: 7, groupBy: "agent", sort: "calls" },
    );
    expect(listed.data?.items.map((item) => item.id)).toEqual([ownerKey.id]);
  });

  test("an agent with output and no calls still appears", async () => {
    const account = await createAccount("Usage Output Only");
    const key = await createApiKey(account, "Quiet");
    recordAgentOutput({ organizationId: account.organizationId, apiKeyId: key.id, userId: account.userId, chars: 0 });
    const { data } = await usageOf(account);
    expect(data.items).toEqual([
      {
        id: key.id,
        name: "Quiet",
        image: null,
        calls: 0,
        errors: 0,
        errorRate: 0,
        changePercent: null,
        estimatedTokens: 0,
        lastUsedAt: null,
      },
    ]);
  });
});

describe("usage by member", () => {
  test("a manager sees everyone and a member sees themselves", async () => {
    const all = await usageOf(owner, "?days=7&groupBy=member");
    expect(all.data.items.map((item) => [item.id, item.name, item.calls])).toEqual([
      [owner.userId, "Usage Owner", 4],
      [teammate.userId, "Usage Teammate", 2],
      [null, null, 1],
    ]);
    expect(all.data.items[1]?.estimatedTokens).toBe(3);
    const own = await usageOf(teammate, "?days=7&groupBy=member");
    expect(own.data.items.map((item) => item.id)).toEqual([teammate.userId]);
  });
});

describe("tokens of private activity", () => {
  test("are hidden from others when none of the calls are visible", async () => {
    const lead = await signUp("Usage Lead");
    const quiet = await joinTeam(lead, "Usage Quiet");
    const key = await createApiKey(quiet, "Private agent");
    const { organizationId } = lead;
    upsertSource(organizationId, { name: "gmail_quiet", config: { kind: "google", services: ["gmail"] } });
    updateSourceOwner({ organizationId, name: "gmail_quiet" }, quiet.userId);
    seed(organizationId, { keyId: key.id, userId: quiet.userId, source: "gmail_quiet" });
    recordAgentOutput({ organizationId, apiKeyId: key.id, userId: quiet.userId, chars: 400 });
    for (const [query, id] of [
      ["?days=7", key.id],
      ["?days=7&groupBy=member", quiet.userId],
    ] as const) {
      const [row] = (await usageOf(lead, query)).data.items;
      expect(row).toMatchObject({ id, calls: 0, estimatedTokens: null });
      const [own] = (await usageOf(quiet, query)).data.items;
      expect(own).toMatchObject({ id, calls: 1, estimatedTokens: 100 });
    }
    seed(organizationId, { keyId: key.id, userId: quiet.userId });
    expect((await usageOf(lead, "?days=7")).data.items[0]).toMatchObject({ calls: 1, estimatedTokens: 100 });
  });
});

describe("usage route", () => {
  test("validates the query and requires authentication", async () => {
    for (const query of ["?days=0", "?days=91", "?groupBy=team", "?sort=name", "?limit=101"])
      expect((await usageOf(owner, query)).error?.code).toBe("INVALID_INPUT");
    expect((await call("/v1/activity/usage")).status).toBe(401);
  });

  test("reports storage failures", () => {
    const failing = withQueryFault(
      (sql) => sql.includes("FROM agent_output_usage"),
      () =>
        listUsageRows(
          { organizationId: owner.organizationId, viewerId: owner.userId, apiKeyId: null, seesEveryone: true },
          { cursor: 0, limit: 10, days: 7, groupBy: "agent", sort: "calls" },
        ),
    );
    expect(failing.error?.code).toBe("STORAGE_FAILED");
  });
});

describe("agent output", () => {
  test.each([
    ["code mode", true, "execute", { code: "return 'olá'" }],
    ["legacy mode", false, "list_connections", {}],
  ])("records one response per tool call in %s", async (_, codeMode, name, args) => {
    env.RUNELAY_ENABLE_EXECUTE = codeMode;
    const account = await createAccount("Usage Gateway");
    const key = await createApiKey(account, "gateway");
    const gateway = await connectGateway(key.key);
    await gateway.listTools();
    expect(outputOf(account.organizationId)).toEqual([]);
    const text = textOf(await gateway.callTool({ name, arguments: args }));
    const row = { day: new Date().toISOString().slice(0, 10), keyId: key.id, userId: account.userId };
    expect(outputOf(account.organizationId)).toEqual([{ ...row, responses: 1, chars: text.length }]);
    await gateway.callTool({ name, arguments: args });
    expect(outputOf(account.organizationId)).toEqual([{ ...row, responses: 2, chars: text.length * 2 }]);
    await gateway.close();
  });

  test("records a failed tool call and the user behind the calls", async () => {
    env.RUNELAY_ENABLE_EXECUTE = false;
    const account = await createAccount("Usage Failure");
    const key = await createApiKey(account, "gateway");
    const gateway = await connectGateway(key.key);
    const result = await gateway.callTool({ name: "read_memory", arguments: { slug: "missing" } });
    expect(result.isError).toBe(true);
    expect(outputOf(account.organizationId)[0]).toMatchObject({ responses: 1, chars: textOf(result).length });
    expect(
      db
        .query<{ userId: string | null }, [string]>(
          "SELECT caller_user_id AS userId FROM tool_calls WHERE organization_id = ?",
        )
        .all(account.organizationId),
    ).toEqual([{ userId: account.userId }]);
    await gateway.close();
  });

  test("a failure to record does not fail the call", async () => {
    env.RUNELAY_ENABLE_EXECUTE = false;
    const account = await createAccount("Usage Fault");
    const gateway = await connectGateway((await createApiKey(account, "gateway")).key);
    const result = await withQueryFaultAsync(
      (sql) => sql.startsWith("INSERT INTO agent_output_usage"),
      () => gateway.callTool({ name: "list_connections", arguments: {} }),
    );
    expect(result.isError).toBeFalsy();
    expect(outputOf(account.organizationId)).toEqual([]);
    await gateway.close();
  });

  test("is deleted with the organization", async () => {
    const account = await createAccount("Usage Deleted");
    recordAgentOutput({ organizationId: account.organizationId, apiKeyId: null, userId: null, chars: 10 });
    expect(outputOf(account.organizationId)).toHaveLength(1);
    expect(deleteOrganizationRows(account.organizationId).error).toBeNull();
    expect(outputOf(account.organizationId)).toEqual([]);
  });
});

test("the migration fills the caller from the key owner", async () => {
  const account = await createAccount("Usage Backfill");
  const key = await createApiKey(account, "legacy");
  seed(account.organizationId, { keyId: key.id });
  seed(account.organizationId, { keyId: "gone" });
  seed(account.organizationId, {});
  const backfill = MIGRATIONS.find((sql) => sql.startsWith("UPDATE tool_calls SET caller_user_id"));
  db.run(backfill ?? "");
  const callers = db
    .query<{ userId: string | null }, [string]>(
      "SELECT caller_user_id AS userId FROM tool_calls WHERE organization_id = ? ORDER BY id",
    )
    .all(account.organizationId);
  expect(callers.map(({ userId }) => userId)).toEqual([account.userId, null, null]);
});
