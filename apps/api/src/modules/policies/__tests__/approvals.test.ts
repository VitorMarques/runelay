import { beforeAll, describe, expect, test } from "bun:test";
import { type ApprovalView, ok, type Page, type PolicyView } from "@runelay/shared";
import { db } from "@/db/connection";
import type { Tool, ToolArgs } from "@/modules/connectors/types/connector.types";
import { callTrackedTool } from "@/modules/gateway/services/tool-call.service";
import type { GatewayCaller } from "@/modules/gateway/types/gateway.types";
import {
  APPROVAL_AGENT_FORBIDDEN_MESSAGE,
  POLICY_AGENT_FORBIDDEN_MESSAGE,
} from "@/modules/policies/constants/policy.constants";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { changeRole, createRole, joinTeam, memberIdOf } from "../../../../test/team-helpers";

let owner: TestAccount;
let member: TestAccount;
let admin: TestAccount;
let key: { id: string; key: string };
let adminKey: { id: string; key: string };

const fakeTool = (source: string, name: string) => {
  const received: ToolArgs[] = [];
  const tool: Tool = {
    name,
    source,
    description: "",
    inputSchema: { type: "object" },
    call: async (args) => {
      received.push(args);
      return ok({ done: true });
    },
  };
  return { tool, received };
};

const callerOf = (account: TestAccount, apiKeyId: string | null = null): GatewayCaller => ({
  organizationId: account.organizationId,
  apiKeyId,
  viewerId: account.userId,
});

const createPolicy = async (account: TestAccount, input: Record<string, unknown>) => {
  const response = await call("/v1/policies", { method: "POST", cookie: account.cookie, json: input });
  return { response, ...(await body<PolicyView>(response)) };
};

const deletePolicies = (account: TestAccount) =>
  db.query("DELETE FROM tool_policies WHERE organization_id = ?").run(account.organizationId);

const decide = (account: TestAccount, id: string, verdict: "approve" | "deny", json: unknown = {}) =>
  call(`/v1/approvals/${id}/${verdict}`, { method: "POST", cookie: account.cookie, json });

const approvalIdOf = (result: Awaited<ReturnType<typeof callTrackedTool>>) =>
  (result.error?.details as { approvalId: string } | undefined)?.approvalId ?? "";

const statusOf = (id: string) =>
  db.query<{ status: string }, [string]>("SELECT status FROM tool_approvals WHERE id = ?").get(id)?.status;

const lastCallOk = (account: TestAccount, tool: string) =>
  db
    .query<{ ok: number }, [string, string]>(
      "SELECT ok FROM tool_calls WHERE organization_id = ? AND tool = ? ORDER BY id DESC LIMIT 1",
    )
    .get(account.organizationId, tool)?.ok;

beforeAll(async () => {
  owner = await signUp("Aprovações");
  member = await joinTeam(owner, "Membro");
  admin = await joinTeam(owner, "Admin", "admin");
  key = await createApiKey(owner, "agente");
  adminKey = await createApiKey(admin, "agente-admin");
});

describe("policies api", () => {
  test("creates, lists by position, updates and deletes policies", async () => {
    const first = await createPolicy(owner, {
      name: "Block deletes",
      source: "github",
      tool: "delete_*",
      action: "deny",
    });
    expect(first.response.status).toBe(201);
    expect(first.data).toMatchObject({ position: 0, enabled: true, conditions: [], createdBy: owner.userId });
    const second = await createPolicy(owner, {
      name: "Big refunds",
      source: "stripe",
      tool: "create_refund",
      action: "approve",
      conditions: [{ path: "amount", op: "gt", value: 1000 }],
    });
    expect(second.data.position).toBe(1);
    const moved = await call(`/v1/policies/${second.data.id}`, {
      method: "PATCH",
      cookie: owner.cookie,
      json: { position: 0, enabled: false },
    });
    expect((await body<PolicyView>(moved)).data).toMatchObject({ position: 0, enabled: false });
    await call(`/v1/policies/${first.data.id}`, { method: "PATCH", cookie: owner.cookie, json: { position: 1 } });
    const listed = await body<PolicyView[]>(await call("/v1/policies", { cookie: owner.cookie }));
    expect(listed.data.map((policy) => policy.name)).toEqual(["Big refunds", "Block deletes"]);
    const removed = await call(`/v1/policies/${first.data.id}`, { method: "DELETE", cookie: owner.cookie });
    expect(removed.status).toBe(200);
    const missing = await call(`/v1/policies/${first.data.id}`, { method: "DELETE", cookie: owner.cookie });
    expect((await body(missing)).error?.code).toBe("POLICY_NOT_FOUND");
    deletePolicies(owner);
  });

  test("validates the body", async () => {
    const badPath = await createPolicy(owner, {
      name: "x",
      source: "*",
      tool: "*",
      action: "deny",
      conditions: [{ path: "a..b", op: "eq", value: 1 }],
    });
    expect(badPath.response.status).toBe(400);
    const badAction = await createPolicy(owner, { name: "x", source: "*", tool: "*", action: "maybe" });
    expect(badAction.response.status).toBe(400);
    const tooMany = await createPolicy(owner, {
      name: "x",
      source: "*",
      tool: "*",
      action: "deny",
      conditions: Array.from({ length: 11 }, () => ({ path: "a", op: "exists" })),
    });
    expect(tooMany.response.status).toBe(400);
  });

  test("needs policies.manage, and policies.agent when the call comes with an API key", async () => {
    const byMember = await createPolicy(member, { name: "x", source: "*", tool: "*", action: "deny" });
    expect(byMember.response.status).toBe(403);
    const byAdminKey = await call("/v1/policies", {
      method: "POST",
      bearer: adminKey.key,
      json: { name: "x", source: "*", tool: "*", action: "allow" },
    });
    expect(byAdminKey.status).toBe(403);
    expect((await body(byAdminKey)).error).toMatchObject({
      code: "FORBIDDEN",
      message: POLICY_AGENT_FORBIDDEN_MESSAGE,
    });
    const byAdminPanel = await createPolicy(admin, { name: "Panel", source: "*", tool: "panel", action: "allow" });
    expect(byAdminPanel.response.status).toBe(201);

    const { data: role } = await createRole(owner, "Policy agent", ["policies.manage", "policies.agent"]);
    const configurer = await joinTeam(owner, "Configurer");
    await changeRole(owner, await memberIdOf(owner, configurer), role.id);
    const configurerKey = await createApiKey(configurer, "configurer");
    const created = await call("/v1/policies", {
      method: "POST",
      bearer: configurerKey.key,
      json: { name: "By key", source: "*", tool: "by_key", action: "allow" },
    });
    expect(created.status).toBe(201);
    const policyId = (await body<PolicyView>(created)).data.id;
    const patched = await call(`/v1/policies/${policyId}`, {
      method: "PATCH",
      bearer: configurerKey.key,
      json: { enabled: false },
    });
    expect((await body<PolicyView>(patched)).data.enabled).toBe(false);
    const removed = await call(`/v1/policies/${policyId}`, { method: "DELETE", bearer: configurerKey.key });
    expect(removed.status).toBe(200);
    expect((await call("/v1/policies", { cookie: member.cookie })).status).toBe(200);
    deletePolicies(owner);
  });

  test("records policy changes in the audit log", async () => {
    const { data } = await createPolicy(owner, { name: "Audited", source: "*", tool: "audited", action: "allow" });
    const event = db
      .query<{ method: string; status: number }, [string]>(
        "SELECT method, status FROM audit_events WHERE organization_id = ? AND path = '/v1/policies' ORDER BY id DESC",
      )
      .get(owner.organizationId);
    expect(event).toMatchObject({ method: "POST", status: 201 });
    await call(`/v1/policies/${data.id}`, { method: "DELETE", cookie: owner.cookie });
  });
});

describe("policy evaluation on connector calls", () => {
  test("calls go through untouched without a matching policy or with allow", async () => {
    const { tool, received } = fakeTool("stripe", "list_charges");
    await createPolicy(owner, { name: "Allow reads", source: "stripe", tool: "list_*", action: "allow" });
    await createPolicy(owner, { name: "Block stripe", source: "stripe", tool: "*", action: "deny" });
    const result = await callTrackedTool(callerOf(owner), tool, { limit: 1 });
    expect(result.data).toEqual({ done: true });
    expect(received).toEqual([{ limit: 1 }]);
    const other = fakeTool("github", "list_repos");
    expect((await callTrackedTool(callerOf(owner), other.tool, {})).error).toBeNull();
    deletePolicies(owner);
  });

  test("deny blocks the call and records it as failed", async () => {
    const { tool, received } = fakeTool("github", "delete_repository");
    await createPolicy(owner, { name: "No deletes", source: "github", tool: "delete_*", action: "deny" });
    const result = await callTrackedTool(callerOf(owner), tool, { repo: "x" });
    expect(result.error?.code).toBe("FORBIDDEN");
    expect(result.error?.message).toBe('Blocked by policy "No deletes".');
    expect(received).toHaveLength(0);
    expect(lastCallOk(owner, "delete_repository")).toBe(0);
    deletePolicies(owner);
  });

  test("approve pauses the call until a human approves the same arguments, once", async () => {
    const { tool, received } = fakeTool("stripe", "create_refund");
    await createPolicy(owner, {
      name: "Big refunds",
      source: "stripe",
      tool: "create_refund",
      action: "approve",
      conditions: [{ path: "amount", op: "gt", value: 1000 }],
    });
    const caller = callerOf(owner, key.id);

    expect((await callTrackedTool(caller, tool, { amount: 10 })).error).toBeNull();
    expect(received).toHaveLength(1);

    const blocked = await callTrackedTool(caller, tool, { amount: 1500, currency: "brl" });
    expect(blocked.error?.code).toBe("APPROVAL_REQUIRED");
    expect(blocked.error?.status).toBe(403);
    const approvalId = approvalIdOf(blocked);
    expect(blocked.error?.message).toBe(
      `"stripe.create_refund" needs human approval (policy "Big refunds"). Ask the user to approve it at http://localhost:4312/approvals/${approvalId}, then run the same call again.`,
    );
    expect(received).toHaveLength(1);
    expect(lastCallOk(owner, "create_refund")).toBe(0);

    const again = await callTrackedTool(caller, tool, { currency: "brl", amount: 1500 });
    expect(approvalIdOf(again)).toBe(approvalId);

    const viewed = await body<ApprovalView>(await call(`/v1/approvals/${approvalId}`, { cookie: owner.cookie }));
    expect(viewed.data).toMatchObject({
      status: "pending",
      source: "stripe",
      tool: "create_refund",
      policyName: "Big refunds",
      args: { amount: 1500, currency: "brl" },
      apiKeyId: key.id,
      apiKeyName: "agente",
      requestedBy: owner.userId,
      requesterEmail: owner.email,
    });
    expect(viewed.data.argsHash).toMatch(/^[0-9a-f]{64}$/);

    const approved = await decide(owner, approvalId, "approve");
    expect(approved.status).toBe(200);
    const decided = (await body<ApprovalView>(approved)).data;
    expect(decided).toMatchObject({
      status: "approved",
      decidedBy: owner.userId,
      deciderApiKeyId: null,
      deciderApiKeyName: null,
    });
    expect(Date.parse(decided.expiresAt) - Date.parse(decided.decidedAt ?? "")).toBe(60 * 60 * 1000);

    const run = await callTrackedTool(caller, tool, { amount: 1500, currency: "brl" });
    expect(run.error).toBeNull();
    expect(received).toHaveLength(2);
    expect(statusOf(approvalId)).toBe("used");

    const rerun = await callTrackedTool(caller, tool, { amount: 1500, currency: "brl" });
    expect(rerun.error?.code).toBe("APPROVAL_REQUIRED");
    expect(approvalIdOf(rerun)).not.toBe(approvalId);
    expect(received).toHaveLength(2);

    const twice = await decide(owner, approvalId, "approve");
    expect(twice.status).toBe(409);
    expect((await body(twice)).error?.code).toBe("CONFLICT");
    deletePolicies(owner);
  });

  test("an approval belongs to the arguments and the requester", async () => {
    const { tool, received } = fakeTool("stripe", "payout");
    await createPolicy(owner, { name: "Payouts", source: "stripe", tool: "payout", action: "approve" });
    const blocked = await callTrackedTool(callerOf(owner), tool, { amount: 1 });
    await decide(owner, approvalIdOf(blocked), "approve");
    const otherArgs = await callTrackedTool(callerOf(owner), tool, { amount: 2 });
    expect(otherArgs.error?.code).toBe("APPROVAL_REQUIRED");
    const otherPerson = await callTrackedTool(callerOf(member), tool, { amount: 1 });
    expect(otherPerson.error?.code).toBe("APPROVAL_REQUIRED");
    expect(received).toHaveLength(0);
    expect((await callTrackedTool(callerOf(owner), tool, { amount: 1 })).error).toBeNull();
    expect(received).toHaveLength(1);
    deletePolicies(owner);
  });

  test("a denied request is not reused and a new call opens a new one", async () => {
    const { tool, received } = fakeTool("github", "merge_pull_request");
    await createPolicy(owner, { name: "Merges", source: "github", tool: "merge_*", action: "approve" });
    const blocked = await callTrackedTool(callerOf(owner), tool, { number: 7 });
    const firstId = approvalIdOf(blocked);
    const denied = await decide(owner, firstId, "deny", { reason: `not today ${"x".repeat(600)}` });
    const deniedView = (await body<ApprovalView>(denied)).data;
    expect(deniedView).toMatchObject({ status: "denied", decidedBy: owner.userId });
    expect(deniedView.reason?.startsWith("not today")).toBe(true);
    expect(deniedView.reason).toHaveLength(500);
    const again = await callTrackedTool(callerOf(owner), tool, { number: 7 });
    expect(again.error?.code).toBe("APPROVAL_REQUIRED");
    expect(approvalIdOf(again)).not.toBe(firstId);
    expect(statusOf(approvalIdOf(again))).toBe("pending");
    expect(received).toHaveLength(0);
    const late = await decide(owner, firstId, "approve");
    expect((await body(late)).error?.code).toBe("CONFLICT");
    deletePolicies(owner);
  });

  test("expired requests and approvals are never used", async () => {
    const { tool, received } = fakeTool("stripe", "transfer");
    await createPolicy(owner, { name: "Transfers", source: "stripe", tool: "transfer", action: "approve" });
    const pending = approvalIdOf(await callTrackedTool(callerOf(owner), tool, { to: "a" }));
    db.query("UPDATE tool_approvals SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(pending);
    const stale = await decide(owner, pending, "approve");
    expect((await body(stale)).error?.code).toBe("CONFLICT");
    expect(statusOf(pending)).toBe("expired");

    const fresh = approvalIdOf(await callTrackedTool(callerOf(owner), tool, { to: "a" }));
    expect(fresh).not.toBe(pending);
    await decide(owner, fresh, "approve");
    db.query("UPDATE tool_approvals SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(fresh);
    const after = await callTrackedTool(callerOf(owner), tool, { to: "a" });
    expect(after.error?.code).toBe("APPROVAL_REQUIRED");
    expect(statusOf(fresh)).toBe("expired");
    expect(received).toHaveLength(0);
    deletePolicies(owner);
  });
});

describe("deciding and listing approvals", () => {
  let approvalId = "";
  let memberApprovalId = "";

  beforeAll(async () => {
    db.query("DELETE FROM tool_approvals WHERE organization_id = ?").run(owner.organizationId);
    const { tool } = fakeTool("stripe", "charge");
    await createPolicy(owner, { name: "Charges", source: "stripe", tool: "charge", action: "approve" });
    approvalId = approvalIdOf(await callTrackedTool(callerOf(owner, key.id), tool, { amount: 5 }));
    memberApprovalId = approvalIdOf(await callTrackedTool(callerOf(member), tool, { amount: 6 }));
  });

  test("an API key decides only with approvals.agent", async () => {
    for (const verdict of ["approve", "deny"] as const) {
      const response = await call(`/v1/approvals/${approvalId}/${verdict}`, {
        method: "POST",
        bearer: adminKey.key,
        json: {},
      });
      expect(response.status).toBe(403);
      expect((await body(response)).error).toMatchObject({
        code: "FORBIDDEN",
        message: APPROVAL_AGENT_FORBIDDEN_MESSAGE,
      });
    }
    expect(statusOf(approvalId)).toBe("pending");
  });

  test("a decision through an API key records the key", async () => {
    const { tool } = fakeTool("stripe", "charge");
    const keyed = approvalIdOf(await callTrackedTool(callerOf(owner, key.id), tool, { amount: 7 }));
    const response = await call(`/v1/approvals/${keyed}/deny`, { method: "POST", bearer: key.key, json: {} });
    expect(response.status).toBe(200);
    expect((await body<ApprovalView>(response)).data).toMatchObject({
      status: "denied",
      decidedBy: owner.userId,
      deciderApiKeyId: key.id,
      deciderApiKeyName: "agente",
    });
    const stored = db
      .query<{ keyId: string | null }, [string]>(
        "SELECT decided_by_api_key_id AS keyId FROM tool_approvals WHERE id = ?",
      )
      .get(keyed);
    expect(stored?.keyId).toBe(key.id);
  });

  test("deciding needs approvals.decide", async () => {
    const response = await decide(member, memberApprovalId, "approve");
    expect(response.status).toBe(403);
    expect(statusOf(memberApprovalId)).toBe("pending");
  });

  test("deciders list the whole team, others only their own requests", async () => {
    const all = await body<Page<ApprovalView>>(await call("/v1/approvals?status=pending", { cookie: owner.cookie }));
    expect(all.data.items.map((item) => item.id)).toEqual(expect.arrayContaining([approvalId, memberApprovalId]));
    const own = await body<Page<ApprovalView>>(await call("/v1/approvals?status=pending", { cookie: member.cookie }));
    expect(own.data.items.map((item) => item.id)).toEqual([memberApprovalId]);
    expect(own.data.total).toBe(1);
    const hidden = await call(`/v1/approvals/${approvalId}`, { cookie: member.cookie });
    expect((await body(hidden)).error?.code).toBe("APPROVAL_NOT_FOUND");
    expect((await call(`/v1/approvals/${memberApprovalId}`, { cookie: member.cookie })).status).toBe(200);
  });

  test("filters by status and paginates on the server", async () => {
    await decide(owner, memberApprovalId, "deny");
    const pending = await body<Page<ApprovalView>>(
      await call("/v1/approvals?status=pending&limit=1", { cookie: owner.cookie }),
    );
    expect(pending.data.items.every((item) => item.status === "pending")).toBe(true);
    expect(pending.data.items).toHaveLength(1);
    const history = await body<Page<ApprovalView>>(
      await call("/v1/approvals?status=history", { cookie: owner.cookie }),
    );
    expect(history.data.items.some((item) => item.id === memberApprovalId)).toBe(true);
    expect(history.data.items.every((item) => item.status !== "pending")).toBe(true);
    const page = await body<Page<ApprovalView>>(await call("/v1/approvals?limit=1&cursor=0", { cookie: owner.cookie }));
    expect(page.data.items).toHaveLength(1);
    expect(page.data.nextCursor).toBe(page.data.total > 1 ? 1 : null);
  });

  test("a solo user approves the request of their own agent in the panel", async () => {
    const response = await decide(owner, approvalId, "approve");
    expect(response.status).toBe(200);
    expect(statusOf(approvalId)).toBe("approved");
  });
});

test("an ownerless key does not list the approvals asked by other ownerless keys", async () => {
  const account = await signUp("Aprovações Sem Dono");
  await createPolicy(account, { name: "Ask", source: "crm", tool: "*", action: "approve" });
  const { tool } = fakeTool("crm", "read_contact");
  const caller = { ...callerOf(account), viewerId: null };
  const asked = await callTrackedTool(caller, { ...tool, readOnly: true }, { id: "secret-contact" });
  expect(asked.error?.code).toBe("APPROVAL_REQUIRED");
  const legacy = await createApiKey(account, "legacy");
  db.query("DELETE FROM api_key_owners WHERE key_id = ?").run(legacy.id);
  const listed = await body<Page<ApprovalView>>(await call("/v1/approvals", { bearer: legacy.key }));
  expect(listed.data).toMatchObject({ items: [], total: 0 });
});
