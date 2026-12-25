import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ok, type PolicyView } from "@runelay/shared";
import { db } from "@/db/connection";
import type { Tool } from "@/modules/connectors/types/connector.types";
import { runCode } from "@/modules/gateway/services/execute.service";
import { callTrackedTool } from "@/modules/gateway/services/tool-call.service";
import type { GatewayCaller } from "@/modules/gateway/types/gateway.types";
import { POLICY_AGENT_FORBIDDEN_MESSAGE } from "@/modules/policies/constants/policy.constants";
import { createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { withEnv } from "../../../../test/sources-helpers";
import { joinTeam } from "../../../../test/team-helpers";

type MethodResult<T> = { data: T; error: { code: string; message: string } | null };
type ApprovalPage = { items: { id: string; apiKeyName: string | null }[]; total: number };

const restores: (() => void)[] = [];

let owner: TestAccount;
let ownerCaller: GatewayCaller;
let adminCaller: GatewayCaller;
let memberCaller: GatewayCaller;

const run = async <T>(caller: GatewayCaller, code: string, allowWrites = false) => {
  const output = await runCode(caller, code, { allowWrites });
  expect(output.error).toBeNull();
  return output.data?.result as MethodResult<T>;
};

const createCode = (input: Record<string, unknown>) => `return await runelay.create_policy(${JSON.stringify(input)});`;

beforeAll(async () => {
  restores.push(withEnv("RUNELAY_ENABLE_EXECUTE", false));
  owner = await signUp("Namespace Owner");
  const admin = await joinTeam(owner, "Namespace Admin", "admin");
  const member = await joinTeam(owner, "Namespace Member");
  const ownerKey = await createApiKey(owner, "owner-agent");
  const adminKey = await createApiKey(admin, "admin-agent");
  const memberKey = await createApiKey(member, "member-agent");
  ownerCaller = { organizationId: owner.organizationId, apiKeyId: ownerKey.id, viewerId: owner.userId };
  adminCaller = { organizationId: owner.organizationId, apiKeyId: adminKey.id, viewerId: admin.userId };
  memberCaller = { organizationId: owner.organizationId, apiKeyId: memberKey.id, viewerId: member.userId };
});

afterAll(() => {
  for (const restore of restores.reverse()) restore();
});

describe("runelay policy methods", () => {
  test("writes are refused inside execute", async () => {
    const refused = await run(ownerCaller, createCode({ name: "x", source: "*", tool: "*", action: "deny" }));
    expect(refused).toMatchObject({ data: null, error: { code: "FORBIDDEN" } });
    expect(refused.error?.message).toContain("execute_write");
    const listed = await run<PolicyView[]>(ownerCaller, "return await runelay.list_policies();");
    expect(listed).toEqual({ data: [], error: null });
  });

  test("writes need policies.agent on top of policies.manage", async () => {
    const byAdmin = await run(adminCaller, createCode({ name: "x", source: "*", tool: "*", action: "deny" }), true);
    expect(byAdmin).toMatchObject({
      data: null,
      error: { code: "FORBIDDEN", message: POLICY_AGENT_FORBIDDEN_MESSAGE },
    });
    const byMember = await run(memberCaller, createCode({ name: "x", source: "*", tool: "*", action: "deny" }), true);
    expect(byMember).toMatchObject({ data: null, error: { code: "FORBIDDEN" } });
  });

  test("create, update and delete inside execute_write with the same validation as REST", async () => {
    const invalid = await run(ownerCaller, createCode({ name: "x", source: "*", tool: "*", action: "maybe" }), true);
    expect(invalid).toMatchObject({ data: null, error: { code: "INVALID_INPUT" } });
    const created = await run<PolicyView>(
      ownerCaller,
      createCode({ name: "Agent refunds", source: "stripe", tool: "create_refund", action: "approve" }),
      true,
    );
    expect(created).toMatchObject({ error: null, data: { name: "Agent refunds", enabled: true, position: 0 } });
    const id = JSON.stringify(created.data.id);
    const empty = await run(ownerCaller, `return await runelay.update_policy({ id: ${id} });`, true);
    expect(empty).toMatchObject({ data: null, error: { code: "INVALID_INPUT" } });
    const updated = await run<PolicyView>(
      ownerCaller,
      `return await runelay.update_policy({ id: ${id}, enabled: false });`,
      true,
    );
    expect(updated).toMatchObject({ error: null, data: { enabled: false } });
    const listed = await run<PolicyView[]>(ownerCaller, "return await runelay.list_policies();");
    expect(listed.data.map((policy) => policy.name)).toEqual(["Agent refunds"]);
    const deleted = await run(ownerCaller, `return await runelay.delete_policy({ id: ${id} });`, true);
    expect(deleted).toEqual({ data: null, error: null });
    const missing = await run(ownerCaller, `return await runelay.delete_policy({ id: ${id} });`, true);
    expect(missing).toMatchObject({ data: null, error: { code: "POLICY_NOT_FOUND" } });
  });
});

describe("runelay approval methods", () => {
  let approvalId = "";

  beforeAll(async () => {
    await run(ownerCaller, createCode({ name: "Charges", source: "stripe", tool: "charge", action: "approve" }), true);
    const tool: Tool = {
      name: "charge",
      source: "stripe",
      description: "",
      inputSchema: { type: "object" },
      call: async () => ok({ done: true }),
    };
    const blocked = await callTrackedTool(ownerCaller, tool, { amount: 9 });
    approvalId = (blocked.error?.details as { approvalId: string } | undefined)?.approvalId ?? "";
  });

  afterAll(() => {
    db.query("DELETE FROM tool_policies WHERE organization_id = ?").run(owner.organizationId);
  });

  test("list_approvals and read_approval show what REST shows, with the key name", async () => {
    const page = await run<ApprovalPage>(ownerCaller, `return await runelay.list_approvals({ status: "pending" });`);
    expect(page.data.items).toEqual([expect.objectContaining({ id: approvalId, apiKeyName: "owner-agent" })]);
    const history = await run<ApprovalPage>(ownerCaller, `return await runelay.list_approvals({ status: "history" });`);
    expect(history.data.total).toBe(0);
    const read = await run(ownerCaller, `return await runelay.read_approval({ id: ${JSON.stringify(approvalId)} });`);
    expect(read).toMatchObject({ error: null, data: { id: approvalId, status: "pending", policyName: "Charges" } });
    const hidden = await run(
      memberCaller,
      `return await runelay.read_approval({ id: ${JSON.stringify(approvalId)} });`,
    );
    expect(hidden).toMatchObject({ data: null, error: { code: "APPROVAL_NOT_FOUND" } });
    const own = await run<ApprovalPage>(memberCaller, "return await runelay.list_approvals();");
    expect(own.data.total).toBe(0);
  });

  test("approve and deny are not part of the namespace", async () => {
    const types = await run<{ types: string }>(ownerCaller, `return await codemode.describe({ path: "runelay" });`);
    const methods = ["list_policies(", "create_policy(", "update_policy(", "delete_policy(", "list_approvals("];
    for (const method of [...methods, "read_approval("]) {
      expect(types.data.types).toContain(method);
    }
    expect(types.data.types).not.toMatch(/\b(approve|deny)\w*\(/);
    const exposed = await runCode(
      ownerCaller,
      `return ["list_approvals", "approve", "approve_approval", "deny", "deny_approval"]
        .filter((name) => typeof runelay[name] !== "undefined");`,
      { allowWrites: true },
    );
    expect(exposed.data?.result).toEqual(["list_approvals"]);
  });
});
