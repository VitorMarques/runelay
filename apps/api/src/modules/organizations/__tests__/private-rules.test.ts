import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { BulkDeleteView, BulkUpdateView, MemberView, MemoryView, SkillView, SourceView } from "@runelay/shared";
import { db } from "@/db/connection";
import { PRIVATE_SHARED_FORBIDDEN_MESSAGE } from "@/modules/organizations/constants/team.constants";
import { canPrivatizeShared } from "@/shared/utils/visibility";
import { withQueryFault, withQueryFaultAsync } from "../../../../test/db-fault-helpers";
import { connectGateway, textOf } from "../../../../test/gateway-helpers";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { type FakeMcpServer, startFakeMcp, withEnv } from "../../../../test/sources-helpers";
import { joinTeam } from "../../../../test/team-helpers";

type Auth = { cookie: string } | { bearer: string };

let owner: TestAccount;
let admin: TestAccount;
let member: TestAccount;
let memberKey: string;
let memberGateway: Client;
let upstream: FakeMcpServer;
const restores: (() => void)[] = [];

const as = (account: TestAccount): Auth => ({ cookie: account.cookie });

const send = (auth: Auth, method: string, path: string, json: Record<string, unknown>) =>
  call(path, { method, ...auth, json });

const createSource = (auth: Auth, name: string, extra: Record<string, unknown> = {}) =>
  send(auth, "POST", "/v1/sources", { name, config: { kind: "mcp", url: upstream.mcpUrl }, ...extra });

const createMemory = (auth: Auth, slug: string, extra: Record<string, unknown> = {}) =>
  send(auth, "POST", "/v1/memories", { slug, name: slug, type: "project", body: `body ${slug}`, ...extra });

const createSkill = (auth: Auth, slug: string, extra: Record<string, unknown> = {}) =>
  send(auth, "POST", "/v1/skills", { slug, name: slug, body: `skill ${slug}`, ...extra });

const expectForbidden = async (response: Response) => {
  expect(response.status).toBe(403);
  const { error } = await body(response);
  expect(error).toMatchObject({ code: "FORBIDDEN", message: PRIVATE_SHARED_FORBIDDEN_MESSAGE });
};

beforeAll(async () => {
  restores.push(withEnv("RUNELAY_ALLOW_PRIVATE_URLS", true), withEnv("RUNELAY_ENABLE_EXECUTE", false));
  upstream = startFakeMcp();
  owner = await signUp("Rules Owner");
  admin = await joinTeam(owner, "Rules Admin", "admin");
  member = await joinTeam(owner, "Rules Member");
  memberKey = (await createApiKey(member, "member")).key;
  memberGateway = await connectGateway(memberKey);
  expect((await createMemory(as(owner), "team-memo")).status).toBe(201);
  expect((await createSkill(as(owner), "team-flow")).status).toBe(201);
  expect((await createSource(as(owner), "team_api")).status).toBe(201);
});

afterAll(async () => {
  await memberGateway.close();
  for (const restore of restores.reverse()) restore();
  upstream.stop();
});

describe("turning shared items private", () => {
  test("a member cannot make a shared memory private, by session, key or gateway", async () => {
    await expectForbidden(await send(as(member), "PATCH", "/v1/memories/team-memo", { visibility: "private" }));
    await expectForbidden(
      await send({ bearer: memberKey }, "PATCH", "/v1/memories/team-memo", { visibility: "private" }),
    );
    const written = await memberGateway.callTool({
      name: "write_memory",
      arguments: { slug: "team-memo", body: "mine now", visibility: "private" },
    });
    expect(written.isError).toBe(true);
    expect(textOf(written)).toContain(PRIVATE_SHARED_FORBIDDEN_MESSAGE);
    const kept = await body<MemoryView>(await call("/v1/memories/team-memo", as(owner)));
    expect(kept.data).toMatchObject({ visibility: "shared", body: "body team-memo" });
  });

  test("a member cannot make a shared skill or source private", async () => {
    await expectForbidden(await send(as(member), "PATCH", "/v1/skills/team-flow", { visibility: "private" }));
    const written = await memberGateway.callTool({
      name: "write_skill",
      arguments: { slug: "team-flow", body: "mine", visibility: "private" },
    });
    expect(written.isError).toBe(true);
    expect(textOf(written)).toContain(PRIVATE_SHARED_FORBIDDEN_MESSAGE);
    await expectForbidden(await send(as(member), "PATCH", "/v1/sources/team_api", { visibility: "private" }));
    expect((await body<SourceView>(await call("/v1/sources/team_api", as(owner)))).data.visibility).toBe("shared");
  });

  test("a member still creates private items and shares their own", async () => {
    const memory = await createMemory(as(member), "member-secret", { visibility: "private" });
    expect(memory.status).toBe(201);
    const skill = await createSkill({ bearer: memberKey }, "member-flow", { visibility: "private" });
    expect(skill.status).toBe(201);
    expect((await createSource(as(member), "member_api", { visibility: "private" })).status).toBe(201);
    const shared = await send(as(member), "PATCH", "/v1/memories/member-secret", { visibility: "shared" });
    expect((await body<MemoryView>(shared)).data.visibility).toBe("shared");
    const again = await send(as(member), "PATCH", "/v1/memories/member-secret", { visibility: "private" });
    await expectForbidden(again);
    const sharedSkill = await send(as(member), "PATCH", "/v1/skills/member-flow", { visibility: "shared" });
    expect((await body<SkillView>(sharedSkill)).data.visibility).toBe("shared");
    const stillPrivate = await send(as(member), "PATCH", "/v1/sources/member_api", { visibility: "private" });
    expect((await body<SourceView>(stillPrivate)).data.visibility).toBe("private");
  });

  test("an admin and the owner can make shared items private", async () => {
    const memory = await send(as(admin), "PATCH", "/v1/memories/team-memo", { visibility: "private" });
    expect((await body<MemoryView>(memory)).data.visibility).toBe("private");
    await send(as(admin), "PATCH", "/v1/memories/team-memo", { visibility: "shared" });
    const skill = await send(as(owner), "PATCH", "/v1/skills/team-flow", { visibility: "private" });
    expect((await body<SkillView>(skill)).data.visibility).toBe("private");
    await send(as(owner), "PATCH", "/v1/skills/team-flow", { visibility: "shared" });
  });

  test("bulk visibility ignores shared sources a member cannot make private", async () => {
    const bulk = (auth: Auth, names: string[]) =>
      send(auth, "PATCH", "/v1/sources/bulk/visibility", { names, visibility: "private" });
    const response = await bulk(as(member), ["team_api", "member_api"]);
    expect(response.status).toBe(200);
    expect((await body<BulkUpdateView>(response)).data).toEqual({ updated: 1 });
    expect((await body<SourceView>(await call("/v1/sources/team_api", as(owner)))).data.visibility).toBe("shared");
    const byAdmin = await bulk(as(admin), ["team_api"]);
    expect((await body<BulkUpdateView>(byAdmin)).data).toEqual({ updated: 1 });
    await send(as(admin), "PATCH", "/v1/sources/bulk/visibility", { names: ["team_api"], visibility: "shared" });
  });

  test("bulk memory visibility skips shared memories a member cannot make private", async () => {
    const bulk = (auth: Auth, slugs: string[]) =>
      send(auth, "PATCH", "/v1/memories/bulk/visibility", { slugs, visibility: "private" });
    expect((await createMemory(as(owner), "bulk-one")).status).toBe(201);
    expect((await createMemory(as(owner), "bulk-two")).status).toBe(201);
    const byOwner = await bulk(as(owner), ["bulk-one", "bulk-two"]);
    expect((await body<BulkUpdateView>(byOwner)).data).toEqual({ updated: 2 });
    const byMember = await bulk(as(member), ["team-memo"]);
    expect(byMember.status).toBe(200);
    expect((await body<BulkUpdateView>(byMember)).data).toEqual({ updated: 0 });
    expect((await body<MemoryView>(await call("/v1/memories/team-memo", as(owner)))).data.visibility).toBe("shared");
  });

  test("bulk memory delete removes only memories the viewer sees", async () => {
    const remove = (auth: Auth, slugs: string[]) => send(auth, "POST", "/v1/memories/bulk/delete", { slugs });
    expect((await createMemory(as(owner), "bulk-gone")).status).toBe(201);
    expect((await createMemory(as(admin), "admin-secret", { visibility: "private" })).status).toBe(201);
    const byOwner = await remove(as(owner), ["bulk-gone", "admin-secret", "ghost"]);
    expect((await body<BulkDeleteView>(byOwner)).data).toEqual({ deleted: 1 });
    expect((await call("/v1/memories/bulk-gone", as(owner))).status).toBe(404);
    expect((await call("/v1/memories/admin-secret", as(admin))).status).toBe(200);
    expect((await remove(as(owner), [])).status).toBe(400);
  });

  test("role lookups that fail surface as STORAGE_FAILED", async () => {
    const fault = (sql: string) => sql.includes("LEFT JOIN organization_roles r");
    const lookup = () => canPrivatizeShared(owner.organizationId, member.userId, "connections.share");
    expect(withQueryFault(fault, lookup).error?.code).toBe("STORAGE_FAILED");
    expect(canPrivatizeShared(owner.organizationId, null, "connections.share").data).toBe(false);
  });
});

describe("leaving the team", () => {
  test("private rows of a member who leaves stay private and private connections are deleted", async () => {
    const leaver = await joinTeam(owner, "Rules Leaver");
    expect((await createMemory(as(leaver), "leaver-notes", { visibility: "private" })).status).toBe(201);
    expect((await createSkill(as(leaver), "leaver-flow", { visibility: "private" })).status).toBe(201);
    expect((await createSource(as(leaver), "leaver_api", { visibility: "private" })).status).toBe(201);
    expect((await call("/v1/memories/leaver-notes", as(owner))).status).toBe(404);
    const members = (await body<MemberView[]>(await call("/v1/organizations/members", as(owner)))).data;
    const memberId = members.find((row) => row.userId === leaver.userId)?.id ?? "";
    expect((await call(`/v1/organizations/members/${memberId}`, { method: "DELETE", ...as(leaver) })).status).toBe(200);
    expect((await call("/v1/memories/leaver-notes", as(owner))).status).toBe(404);
    expect((await call("/v1/memories/leaver-notes", { bearer: memberKey })).status).toBe(404);
    expect((await call("/v1/skills/leaver-flow", as(owner))).status).toBe(404);
    expect((await call("/v1/sources/leaver_api", as(owner))).status).toBe(404);
    const rows = db
      .query<{ total: number }, [string]>("SELECT COUNT(*) AS total FROM sources WHERE owner_user_id = ?")
      .get(leaver.userId);
    expect(rows?.total).toBe(0);
    expect((await call("/v1/memories/member-secret", as(owner))).status).toBe(200);
  });

  test("a failed private connection lookup keeps the member", async () => {
    const stays = await joinTeam(owner, "Rules Stays");
    const members = (await body<MemberView[]>(await call("/v1/organizations/members", as(owner)))).data;
    const memberId = members.find((row) => row.userId === stays.userId)?.id ?? "";
    const response = await withQueryFaultAsync(
      (sql) => sql.startsWith("SELECT name FROM sources WHERE organization_id = ? AND owner_user_id = ?"),
      () => call(`/v1/organizations/members/${memberId}`, { method: "DELETE", ...as(owner) }),
    );
    expect((await body(response)).error?.code).toBe("STORAGE_FAILED");
    expect((await call("/v1/organizations/members", as(stays))).status).toBe(200);
  });
});
