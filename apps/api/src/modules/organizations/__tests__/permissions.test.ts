import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { type ApiKeyView, type MemoryView, ok, type RoleView } from "@runelay/shared";
import { db } from "@/db/connection";
import type { Tool } from "@/modules/connectors/types/connector.types";
import { callTrackedTool } from "@/modules/gateway/services/tool-call.service";
import {
  API_KEY_MANAGE_FORBIDDEN_MESSAGE,
  ORGANIZATION_SETTINGS_FORBIDDEN_MESSAGE,
  ROLE_FORBIDDEN_MESSAGE,
} from "@/modules/organizations/constants/role.constants";
import { PRIVATE_SHARED_FORBIDDEN_MESSAGE } from "@/modules/organizations/constants/team.constants";
import { resolvePermissions } from "@/modules/organizations/services/permission.service";
import { connectGateway, textOf } from "../../../../test/gateway-helpers";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { withEnv } from "../../../../test/sources-helpers";
import { changeRole, createRole, joinTeam, memberIdOf } from "../../../../test/team-helpers";

type Auth = { cookie: string } | { bearer: string };

let owner: TestAccount;
let member: TestAccount;
let reader: TestAccount;
let readerRole: RoleView;
let readerKey: string;
let legacyKey: string;
let gateway: Client;
let restoreExecute: () => void;

const send = (auth: Auth, method: string, path: string, json: unknown = {}) => call(path, { method, ...auth, json });

const createMemory = (auth: Auth, slug: string) =>
  send(auth, "POST", "/v1/memories", { slug, name: slug, type: "project", body: `body ${slug}` });

const createSkill = (auth: Auth, slug: string) =>
  send(auth, "POST", "/v1/skills", { slug, name: slug, body: `skill ${slug}` });

const assign = async (account: TestAccount, role: string) =>
  expect((await changeRole(owner, await memberIdOf(owner, account), role)).status).toBe(200);

const WRITE_ROUTES: [string, string][] = [
  ["POST", "/v1/memories"],
  ["PATCH", "/v1/memories/team-memo"],
  ["DELETE", "/v1/memories/team-memo"],
  ["POST", "/v1/memories/import"],
  ["POST", "/v1/memories/bulk/folder"],
  ["PATCH", "/v1/memories/bulk/visibility"],
  ["POST", "/v1/memories/bulk/delete"],
  ["POST", "/v1/skills"],
  ["POST", "/v1/skills/import"],
  ["POST", "/v1/skills/upload"],
  ["POST", "/v1/skills/upload/private"],
  ["POST", "/v1/skills/github/install"],
  ["POST", "/v1/skills/github/install-many"],
  ["PATCH", "/v1/skills/team-flow"],
  ["DELETE", "/v1/skills/team-flow"],
  ["POST", "/v1/memory-folders"],
  ["PATCH", "/v1/memory-folders/any"],
  ["DELETE", "/v1/memory-folders/any"],
  ["POST", "/v1/sources"],
  ["POST", "/v1/sources/import"],
  ["PATCH", "/v1/sources/bulk/visibility"],
  ["POST", "/v1/sources/bulk/context"],
  ["PATCH", "/v1/sources/any"],
  ["DELETE", "/v1/sources/any"],
  ["POST", "/v1/sources/any/accounts"],
  ["POST", "/v1/sources/any/oauth"],
  ["POST", "/v1/catalog/install"],
];

beforeAll(async () => {
  restoreExecute = withEnv("RUNELAY_ENABLE_EXECUTE", false);
  owner = await signUp("Perm Owner");
  member = await joinTeam(owner, "Perm Member");
  reader = await joinTeam(owner, "Perm Reader");
  readerRole = (await createRole(owner, "Leitor", [])).data;
  await assign(reader, readerRole.id);
  readerKey = (await createApiKey(reader, "reader")).key;
  gateway = await connectGateway(readerKey);
  const legacy = await createApiKey(owner, "legacy");
  db.query("DELETE FROM api_key_owners WHERE key_id = ?").run(legacy.id);
  legacyKey = legacy.key;
  expect((await createMemory({ cookie: owner.cookie }, "team-memo")).status).toBe(201);
  expect((await createSkill({ cookie: owner.cookie }, "team-flow")).status).toBe(201);
});

afterAll(async () => {
  await gateway.close();
  restoreExecute();
});

test("malformed or non-array stored permissions grant nothing", () => {
  for (const stored of ["", '["memories.write"', "null", "{}", '"memories.write"']) {
    expect(resolvePermissions("role_broken", stored)).toEqual([]);
  }
  expect(resolvePermissions("role_valid", '["memories.write"]')).toEqual(["memories.write"]);
});

describe("panel routes", () => {
  test("a role without permissions reads everything but writes nothing, by session or by key", async () => {
    for (const auth of [{ cookie: reader.cookie }, { bearer: readerKey }]) {
      for (const path of ["/v1/memories", "/v1/skills", "/v1/sources", "/v1/memory-folders"])
        expect((await call(path, auth)).status).toBe(200);
      for (const [method, path] of WRITE_ROUTES) {
        const response = await send(auth, method, path);
        expect([method, path, response.status]).toEqual([method, path, 403]);
        expect((await body(response)).error).toMatchObject({ code: "FORBIDDEN", message: ROLE_FORBIDDEN_MESSAGE });
      }
    }
    expect((await body<MemoryView>(await call("/v1/memories/team-memo", { cookie: owner.cookie }))).data.body).toBe(
      "body team-memo",
    );
  });

  test("granting a permission takes effect on the next request", async () => {
    const { data: writer } = await createRole(owner, "Escritor", ["memories.write"]);
    await assign(reader, writer.id);
    expect((await createMemory({ bearer: readerKey }, "reader-note")).status).toBe(201);
    expect((await send({ cookie: reader.cookie }, "DELETE", "/v1/memories/reader-note")).status).toBe(403);
    await assign(reader, readerRole.id);
    expect((await createMemory({ cookie: reader.cookie }, "reader-again")).status).toBe(403);
  });

  test("the built-in member writes content but deletes nothing", async () => {
    expect((await createMemory({ cookie: member.cookie }, "member-note")).status).toBe(201);
    expect((await createSkill({ cookie: member.cookie }, "member-flow")).status).toBe(201);
    expect((await send({ cookie: member.cookie }, "DELETE", "/v1/memories/member-note")).status).toBe(403);
    expect((await send({ cookie: member.cookie }, "DELETE", "/v1/skills/member-flow")).status).toBe(403);
    expect((await send({ cookie: owner.cookie }, "DELETE", "/v1/memories/member-note")).status).toBe(200);
  });

  test("privatizing a shared memory needs memories.delete", async () => {
    const { data: curator } = await createRole(owner, "Curador", ["memories.write", "memories.delete"]);
    const { data: writer } = await createRole(owner, "Redator", ["memories.write"]);
    await assign(reader, writer.id);
    const refused = await send({ cookie: reader.cookie }, "PATCH", "/v1/memories/team-memo", { visibility: "private" });
    expect((await body(refused)).error?.message).toBe(PRIVATE_SHARED_FORBIDDEN_MESSAGE);
    await assign(reader, curator.id);
    const allowed = await send({ cookie: reader.cookie }, "PATCH", "/v1/memories/team-memo", { visibility: "private" });
    expect((await body<MemoryView>(allowed)).data.visibility).toBe("private");
    await send({ cookie: reader.cookie }, "PATCH", "/v1/memories/team-memo", { visibility: "shared" });
    await assign(reader, readerRole.id);
  });
});

describe("gateway writes", () => {
  test("write tools refuse a key whose owner lacks the permission, reads still work", async () => {
    const calls = [
      { name: "write_memory", arguments: { slug: "gw-note", body: "x" } },
      { name: "import_memory", arguments: { items: [{ slug: "gw-import", body: "x" }] } },
      { name: "write_skill", arguments: { slug: "gw-flow", body: "x" } },
      { name: "write_skill_file", arguments: { slug: "team-flow", path: "run.sh", content: "echo" } },
    ];
    for (const request of calls) {
      const result = await gateway.callTool(request);
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain(ROLE_FORBIDDEN_MESSAGE);
    }
    const read = await gateway.callTool({ name: "read_memory", arguments: { slug: "team-memo" } });
    expect(read.isError).toBeFalsy();
    expect((await call("/v1/memories/gw-note", { cookie: owner.cookie })).status).toBe(404);
  });

  test("write tools work once the role allows them", async () => {
    const { data: writer } = await createRole(owner, "Agente", ["memories.write", "skills.write"]);
    await assign(reader, writer.id);
    const memory = await gateway.callTool({ name: "write_memory", arguments: { slug: "gw-ok", body: "ok" } });
    expect(memory.isError).toBeFalsy();
    const skill = await gateway.callTool({ name: "write_skill", arguments: { slug: "gw-ok-flow", body: "ok" } });
    expect(skill.isError).toBeFalsy();
    await assign(reader, readerRole.id);
  });
});

describe("connector tools", () => {
  const connectorTool = (name: string, readOnly?: boolean) => {
    const state = { calls: 0 };
    const tool: Tool = {
      name,
      source: "crm",
      description: "",
      inputSchema: { type: "object" },
      readOnly,
      call: async () => {
        state.calls += 1;
        return ok({ done: true });
      },
    };
    return { tool, state };
  };

  const callerOf = (viewerId: string | null) => ({
    organizationId: owner.organizationId,
    apiKeyId: null,
    viewerId,
  });

  const lastCallOk = (tool: string) =>
    db
      .query<{ ok: number }, [string, string]>(
        "SELECT ok FROM tool_calls WHERE organization_id = ? AND tool = ? ORDER BY id DESC LIMIT 1",
      )
      .get(owner.organizationId, tool)?.ok;

  test("tools that are not read-only need connections.write, before any policy, and are recorded", async () => {
    const policy = await send({ cookie: owner.cookie }, "POST", "/v1/policies", {
      name: "Contacts",
      source: "crm",
      tool: "create_contact",
      action: "approve",
    });
    expect(policy.status).toBe(201);
    const { tool, state } = connectorTool("create_contact", false);
    for (const viewerId of [reader.userId, null]) {
      const refused = await callTrackedTool(callerOf(viewerId), tool, {});
      expect(refused.error).toMatchObject({ code: "FORBIDDEN", message: ROLE_FORBIDDEN_MESSAGE });
      expect(lastCallOk("create_contact")).toBe(0);
    }
    expect((await callTrackedTool(callerOf(member.userId), tool, {})).error?.code).toBe("APPROVAL_REQUIRED");
    expect(state.calls).toBe(0);
    db.query("DELETE FROM tool_policies WHERE organization_id = ?").run(owner.organizationId);
    expect((await callTrackedTool(callerOf(member.userId), tool, {})).error).toBeNull();
    expect(state.calls).toBe(1);
  });

  test("a tool without a read-only hint counts as a write", async () => {
    const { tool, state } = connectorTool("mystery");
    expect((await callTrackedTool(callerOf(reader.userId), tool, {})).error?.code).toBe("FORBIDDEN");
    expect(state.calls).toBe(0);
  });

  test("read-only tools need no permission", async () => {
    const { tool, state } = connectorTool("list_contacts", true);
    for (const viewerId of [reader.userId, null])
      expect((await callTrackedTool(callerOf(viewerId), tool, {})).error).toBeNull();
    expect(state.calls).toBe(2);
    expect(lastCallOk("list_contacts")).toBe(1);
  });

  test("a viewer connects an agent with their own key and stays read-only", async () => {
    const viewer = await joinTeam(owner, "Perm Viewer", "viewer");
    const { key } = await createApiKey(viewer, "viewer-agent");
    for (const auth of [{ cookie: viewer.cookie }, { bearer: key }]) {
      expect((await call("/v1/memories", auth)).status).toBe(200);
      expect((await call("/v1/sources", auth)).status).toBe(200);
      expect((await createMemory(auth, "viewer-note")).status).toBe(403);
    }
    const { tool } = connectorTool("delete_contact", false);
    expect((await callTrackedTool(callerOf(viewer.userId), tool, {})).error?.code).toBe("FORBIDDEN");
  });
});

describe("code mode writes", () => {
  const execute = async (code: string) => {
    const restore = withEnv("RUNELAY_ENABLE_EXECUTE", true);
    try {
      const result = await gateway.callTool({ name: "execute", arguments: { code } });
      expect(result.isError).toBeFalsy();
      return (JSON.parse(textOf(result)) as { result: unknown }).result;
    } finally {
      restore();
    }
  };

  test("runelay write methods follow the role, reads still work", async () => {
    const refused = await execute(`return Promise.all([
      runelay.write_memory({ slug: "cm-note", body: "x" }),
      runelay.import_memory({ items: [{ slug: "cm-import", body: "x" }] }),
      runelay.write_skill({ slug: "cm-flow", body: "x" }),
      runelay.write_skill_file({ slug: "team-flow", path: "run.sh", content: "echo" }),
    ]).then((results) => results.map(({ error }) => error?.message));`);
    expect(refused).toEqual(Array(4).fill(ROLE_FORBIDDEN_MESSAGE));
    expect(await execute(`return (await runelay.read_memory({ slug: "team-memo" })).data?.body;`)).toBe(
      "body team-memo",
    );
    const { data: writer } = await createRole(owner, "Codemode", ["memories.write"]);
    await assign(reader, writer.id);
    expect(await execute(`return (await runelay.write_memory({ slug: "cm-ok", body: "ok" })).error;`)).toBeNull();
    await assign(reader, readerRole.id);
  });
});

describe("legacy keys", () => {
  test("ownerless keys have no write permissions", async () => {
    const auth = { bearer: legacyKey };
    for (const response of [
      await createMemory(auth, "legacy-note"),
      await createSkill(auth, "legacy-flow"),
      await send(auth, "POST", "/v1/memory-folders", { name: "Legacy", color: "blue" }),
      await send(auth, "DELETE", "/v1/sources/any"),
    ]) {
      expect(response.status).toBe(403);
      expect((await body(response)).error?.message).toBe(ROLE_FORBIDDEN_MESSAGE);
    }
    expect((await call("/v1/organizations/roles", auth)).status).toBe(401);
  });
});

describe("api keys", () => {
  test("anyone manages their own keys, others need apiKeys.manage", async () => {
    const own = await createApiKey(member, "member-own");
    const ownerKey = await createApiKey(owner, "owner-own");
    const listed = (await body<ApiKeyView[]>(await call("/v1/api-keys", { cookie: member.cookie }))).data;
    expect(listed.find((key) => key.id === own.id)?.ownerId).toBe(member.userId);
    expect(listed.find((key) => key.id === ownerKey.id)?.ownerId).toBe(owner.userId);
    expect((await call(`/v1/api-keys/${own.id}/activity`, { cookie: member.cookie })).status).toBe(200);
    for (const response of [
      await call(`/v1/api-keys/${ownerKey.id}/activity`, { cookie: member.cookie }),
      await call(`/v1/api-keys/${ownerKey.id}`, { method: "DELETE", cookie: member.cookie }),
    ]) {
      expect(response.status).toBe(403);
      expect((await body(response)).error?.message).toBe(API_KEY_MANAGE_FORBIDDEN_MESSAGE);
    }
    expect((await call(`/v1/api-keys/${own.id}`, { method: "DELETE", cookie: member.cookie })).status).toBe(200);
    expect((await call("/v1/api-keys/missing", { method: "DELETE", cookie: member.cookie })).status).toBe(404);
    const { data: keeper } = await createRole(owner, "Chaveiro", ["apiKeys.manage"]);
    await assign(reader, keeper.id);
    expect((await call(`/v1/api-keys/${ownerKey.id}/secret`, { cookie: reader.cookie })).status).toBe(404);
    expect((await call(`/v1/api-keys/${ownerKey.id}/activity`, { cookie: reader.cookie })).status).toBe(200);
    expect((await call(`/v1/api-keys/${ownerKey.id}`, { method: "DELETE", cookie: reader.cookie })).status).toBe(200);
    await assign(reader, readerRole.id);
  });
});

describe("organization settings", () => {
  test("editing the organization follows organization.settings", async () => {
    const path = `/v1/organizations/${owner.organizationId}`;
    const refused = await send({ cookie: reader.cookie }, "PATCH", path, { name: "Nope" });
    expect(refused.status).toBe(403);
    expect((await body(refused)).error?.message).toBe(ORGANIZATION_SETTINGS_FORBIDDEN_MESSAGE);
    const { data: settings } = await createRole(owner, "Configurador", ["organization.settings"]);
    await assign(reader, settings.id);
    expect((await send({ cookie: reader.cookie }, "PATCH", path, { name: "Renomeado" })).status).toBe(200);
    expect((await send({ cookie: reader.cookie }, "DELETE", path)).status).toBe(403);
    await assign(reader, readerRole.id);
  });
});
