import { beforeAll, expect, spyOn, test } from "bun:test";
import { type AgentApiKeyView, ok } from "@runelay/shared";
import { db } from "@/db/connection";
import { recordAgentOutput } from "@/modules/activity/repositories/usage.repository";
import * as apiKeyRepository from "@/modules/api-keys/repositories/api-key.repository";
import { findApiKeyIdsByName, findOrganizationOwner } from "@/modules/api-keys/repositories/api-key.repository";
import { createApiKey as createExpiringKey, issueAgentApiKey } from "@/modules/api-keys/services/api-key.service";
import { auth } from "@/modules/auth/lib/better-auth";
import { withQueryFault, withQueryFaultAsync } from "../../../../test/db-fault-helpers";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { joinTeam } from "../../../../test/team-helpers";

let account: TestAccount;
let computerKey: string;
let computerKeyId: string;

const issue = (name: string, bearer = computerKey) =>
  call("/v1/api-keys/agent", { method: "POST", bearer, json: { name } });

const auditedPaths = (organizationId: string) =>
  db
    .query<{ path: string; status: number }, [string]>(
      "SELECT path, status FROM audit_events WHERE organization_id = ? AND path = '/v1/api-keys/agent'",
    )
    .all(organizationId);

beforeAll(async () => {
  account = await signUp("Agent Keys");
  const computer = await createApiKey(account, "andre@laptop");
  computerKey = computer.key;
  computerKeyId = computer.id;
});

test("an api key creates a named agent key for the same organization", async () => {
  const response = await issue("Cursor · laptop");
  expect(response.status).toBe(201);
  const { data } = await body<AgentApiKeyView>(response);
  expect(data).toMatchObject({ name: "Cursor · laptop", ownerId: account.userId, rotated: 0 });
  expect(data.key.startsWith("rnl_")).toBe(true);
  const status = await call("/v1/cli/status", { bearer: data.key });
  expect(status.status).toBe(200);
  expect(findApiKeyIdsByName(account.organizationId, account.userId, "Cursor · laptop").data).toEqual([data.id]);
  expect(auditedPaths(account.organizationId).some((row) => row.status === 201)).toBe(true);
});

test("issuing the same name again rotates the key and revokes the old one", async () => {
  const first = (await body<AgentApiKeyView>(await issue("Codex · laptop"))).data;
  const second = (await body<AgentApiKeyView>(await issue("Codex · laptop"))).data;
  expect(second.rotated).toBe(1);
  expect(second.key).not.toBe(first.key);
  expect((await call("/v1/cli/status", { bearer: first.key })).status).toBe(401);
  expect((await call("/v1/cli/status", { bearer: second.key })).status).toBe(200);
  expect(findApiKeyIdsByName(account.organizationId, account.userId, "Codex · laptop").data).toEqual([second.id]);
});

test("rotating a key keeps the usage of the agent together", async () => {
  const name = "Windsurf · laptop";
  const { organizationId, userId } = account;
  const first = (await body<AgentApiKeyView>(await issue(name))).data;
  const insert = db.query(
    "INSERT INTO tool_calls (organization_id, api_key_id, source, tool, ok, duration_ms) VALUES (?, ?, 'linear', 'search', 1, 1)",
  );
  insert.run(organizationId, first.id);
  recordAgentOutput({ organizationId, apiKeyId: first.id, userId, chars: 10 });
  const otherDay = db.query(
    "INSERT INTO agent_output_usage (organization_id, day, api_key_id, user_id, responses, chars) VALUES (?, '2000-01-01', ?, ?, ?, ?)",
  );
  otherDay.run(organizationId, first.id, userId, 1, 5);
  const second = (await body<AgentApiKeyView>(await issue(name))).data;
  const total = (table: string, id: string) =>
    db.query<{ total: number }, [string]>(`SELECT COUNT(*) AS total FROM ${table} WHERE api_key_id = ?`).get(id)?.total;
  for (const [table, rows] of [
    ["tool_calls", 1],
    ["agent_output_usage", 2],
  ] as const) {
    expect(total(table, first.id)).toBe(0);
    expect(total(table, second.id)).toBe(rows);
  }
  otherDay.run(organizationId, first.id, userId, 2, 7);
  expect(apiKeyRepository.replaceApiKeyRows(organizationId, [first.id], second.id).error).toBeNull();
  expect(
    db
      .query<{ responses: number; chars: number }, [string]>(
        "SELECT responses, chars FROM agent_output_usage WHERE api_key_id = ? AND day = '2000-01-01'",
      )
      .get(second.id),
  ).toEqual({ responses: 3, chars: 12 });
});

test("an agent key can rotate itself", async () => {
  const first = (await body<AgentApiKeyView>(await issue("Kimi Code · laptop"))).data;
  const second = (await body<AgentApiKeyView>(await issue("Kimi Code · laptop", first.key))).data;
  expect(second.rotated).toBe(1);
  expect((await call("/v1/cli/status", { bearer: second.key })).status).toBe(200);
});

test("keys with the same name in another organization are left alone", async () => {
  const other = await signUp("Other Agent Keys");
  const otherKey = (await createApiKey(other, "other@desk")).key;
  const theirs = (await body<AgentApiKeyView>(await issue("Grok · shared", otherKey))).data;
  const ours = (await body<AgentApiKeyView>(await issue("Grok · shared"))).data;
  expect(ours.rotated).toBe(0);
  expect((await call("/v1/cli/status", { bearer: theirs.key })).status).toBe(200);
});

test("the computer key checks an agent key without marking the agent key as used", async () => {
  const agent = (await body<AgentApiKeyView>(await issue("Gemini CLI · laptop"))).data;
  const check = (key: string, name = "Gemini CLI · laptop", bearer = computerKey) =>
    call("/v1/api-keys/agent/check", { method: "POST", bearer, json: { name, key } });
  const valid = await check(agent.key);
  expect(valid.status).toBe(200);
  expect((await body<{ valid: boolean }>(valid)).data).toEqual({ valid: true });
  expect((await body<{ valid: boolean }>(await check("rnl_wrong"))).data).toEqual({ valid: false });
  expect((await body<{ valid: boolean }>(await check(agent.key, "Cursor · other"))).data).toEqual({ valid: false });
  const lastRequest = db
    .query<{ lastRequest: string | null }, [string]>("SELECT lastRequest FROM apikey WHERE id = ?")
    .get(agent.id)?.lastRequest;
  expect(lastRequest ?? null).toBeNull();
  const session = await call("/v1/api-keys/agent/check", {
    method: "POST",
    cookie: account.cookie,
    json: { name: "x", key: "y" },
  });
  expect(session.status).toBe(401);
});

test("a panel session cannot use the agent endpoint", async () => {
  const response = await call("/v1/api-keys/agent", { method: "POST", cookie: account.cookie, json: { name: "x" } });
  expect(response.status).toBe(401);
  expect((await body(response)).error?.code).toBe("API_KEY_REQUIRED");
});

test("requests without credentials or with a blank name are rejected", async () => {
  const anonymous = await call("/v1/api-keys/agent", { method: "POST", json: { name: "x" } });
  expect(anonymous.status).toBe(401);
  expect((await body(anonymous)).error?.code).toBe("UNAUTHORIZED");
  const blank = await issue(" ");
  expect(blank.status).toBe(400);
  expect((await body(blank)).error?.code).toBe("INVALID_INPUT");
});

test("the session routes still require a session for bearer requests", async () => {
  const response = await call("/v1/api-keys", { bearer: computerKey });
  expect(response.status).toBe(401);
  expect((await body(response)).error?.code).toBe("SESSION_REQUIRED");
});

test("an organization without members or a key without owner cannot issue keys", async () => {
  expect(findOrganizationOwner("missing-org").error?.code).toBe("FORBIDDEN");
  expect((await issueAgentApiKey("missing-org", "ghost", computerKeyId, "Cursor · ghost")).error?.code).toBe(
    "API_KEY_NOT_FOUND",
  );
  expect((await issueAgentApiKey(account.organizationId, null, computerKeyId, "Cursor · ghost")).error?.code).toBe(
    "FORBIDDEN",
  );
});

test("a member's key issues agent keys owned by the member, never by the owner", async () => {
  const member = await joinTeam(account, "Agent Member");
  const memberKey = (await createApiKey(member, "member@laptop")).key;
  const ownerAgent = (await body<AgentApiKeyView>(await issue("Shared · name"))).data;
  const response = await issue("Shared · name", memberKey);
  expect(response.status).toBe(201);
  const issued = (await body<AgentApiKeyView>(response)).data;
  expect(issued).toMatchObject({ ownerId: member.userId, rotated: 0 });
  expect((await call("/v1/cli/status", { bearer: ownerAgent.key })).status).toBe(200);
  const deleted = await call("/v1/memories/anything", { method: "DELETE", bearer: issued.key });
  expect(deleted.status).toBe(403);
  const check = (bearer: string) =>
    call("/v1/api-keys/agent/check", { method: "POST", bearer, json: { name: "Shared · name", key: ownerAgent.key } });
  expect((await body<{ valid: boolean }>(await check(memberKey))).data).toEqual({ valid: false });
  expect((await body<{ valid: boolean }>(await check(computerKey))).data).toEqual({ valid: true });
});

test("an ownerless key cannot check agent keys and has no permissions", async () => {
  const legacy = await auth.api.createApiKey({
    body: { name: "legacy", organizationId: account.organizationId, userId: account.userId },
  });
  const check = await call("/v1/api-keys/agent/check", {
    method: "POST",
    bearer: legacy.key,
    json: { name: "legacy", key: legacy.key },
  });
  expect((await body<{ valid: boolean }>(check)).data).toEqual({ valid: false });
  const write = await call("/v1/memories", {
    method: "POST",
    bearer: legacy.key,
    json: { slug: "legacy-note", name: "x", type: "project", body: "x" },
  });
  expect(write.status).toBe(403);
});

test("repository lookups report storage failures", () => {
  withQueryFault(
    (sql) => sql.includes("WHERE k.referenceId = ? AND o.user_id = ? AND k.name = ?") || sql.includes("FROM member"),
    () => {
      expect(findApiKeyIdsByName(account.organizationId, account.userId, "x").error?.code).toBe("STORAGE_FAILED");
      expect(findOrganizationOwner(account.organizationId).error?.code).toBe("STORAGE_FAILED");
    },
  );
});

test("the service propagates lookup, owner and create failures", async () => {
  const lookup = await withQueryFaultAsync(
    (sql) => sql.includes("WHERE k.referenceId = ? AND o.user_id = ? AND k.name = ?"),
    () => issueAgentApiKey(account.organizationId, account.userId, computerKeyId, "OpenCode · laptop"),
  );
  expect(lookup.error?.code).toBe("STORAGE_FAILED");
  const owner = await withQueryFaultAsync(
    (sql) => sql.includes("FROM member WHERE organizationId = ? ORDER BY role"),
    () => issueAgentApiKey(account.organizationId, account.userId, computerKeyId, "OpenCode · laptop"),
  );
  expect(owner.error?.code).toBe("STORAGE_FAILED");
  const rejected = spyOn(auth.api, "createApiKey").mockRejectedValueOnce(new Error("boom"));
  try {
    expect(
      (await issueAgentApiKey(account.organizationId, account.userId, computerKeyId, "OpenCode · laptop")).error?.code,
    ).toBe("STORAGE_FAILED");
  } finally {
    rejected.mockRestore();
  }
});

test("a failed revoke removes the new key and keeps the old one", async () => {
  const first = (await body<AgentApiKeyView>(await issue("Hermes Agent · laptop"))).data;
  let faults = 0;
  const result = await withQueryFaultAsync(
    (sql) => {
      if (!sql.includes("DELETE FROM api_key_owners")) return false;
      faults += 1;
      return faults === 1;
    },
    () => issueAgentApiKey(account.organizationId, account.userId, computerKeyId, "Hermes Agent · laptop"),
  );
  expect(result.error?.code).toBe("STORAGE_FAILED");
  expect(findApiKeyIdsByName(account.organizationId, account.userId, "Hermes Agent · laptop").data).toEqual([first.id]);
});

test("a key that disappeared before the revoke does not fail the rotation", async () => {
  const spy = spyOn(apiKeyRepository, "findApiKeyIdsByName").mockReturnValue(ok(["already-gone"]));
  try {
    const result = await issueAgentApiKey(account.organizationId, account.userId, computerKeyId, "OpenClaw · laptop");
    expect(result.error).toBeNull();
    expect(result.data?.rotated).toBe(1);
  } finally {
    spy.mockRestore();
  }
});

test("an agent key inherits the expiry of the key that issued it and cannot outlive it", async () => {
  const expiring = await createExpiringKey(account.organizationId, account.userId, "CLI expiring", 30 * 24 * 60 * 60);
  const issued = (await body<AgentApiKeyView>(await issue("Cursor · expiring", expiring.data?.key))).data;
  const expiry = (view: { expiresAt?: string | Date | null } | null | undefined) =>
    new Date(view?.expiresAt ?? 0).getTime();
  expect(expiry(issued)).toBeGreaterThan(expiry(expiring.data) - 60_000);
  expect(expiry(issued)).toBeLessThan(expiry(expiring.data));
  const chained = (await body<AgentApiKeyView>(await issue("Codex · expiring", issued.key))).data;
  expect(expiry(chained)).toBeLessThan(expiry(issued));
  const unlimited = (await body<AgentApiKeyView>(await issue("Cursor · unlimited"))).data;
  expect(unlimited.expiresAt).toBeNull();
});

test("a key about to expire cannot issue agent keys", async () => {
  const expiring = await createExpiringKey(account.organizationId, account.userId, "CLI dying", 2 * 24 * 60 * 60);
  db.query("UPDATE apikey SET expiresAt = ? WHERE id = ?").run(
    new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    expiring.data?.id ?? "",
  );
  const response = await issue("Cursor · dying", expiring.data?.key);
  expect(response.status).toBe(403);
  expect((await body<null>(response)).error?.code).toBe("API_KEY_EXPIRING");
});
