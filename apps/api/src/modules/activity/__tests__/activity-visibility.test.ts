import { beforeAll, expect, test } from "bun:test";
import type { ActivityCallView, ActivitySummaryView, Page } from "@runelay/shared";
import { db } from "@/db/connection";
import { MIGRATIONS } from "@/db/schema";
import { recordToolCall } from "@/modules/activity/repositories/activity.repository";
import { updateSourceOwner, upsertSource } from "@/modules/sources/repositories/source.repository";
import { connectGateway } from "../../../../test/gateway-helpers";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { withEnv } from "../../../../test/sources-helpers";
import { joinTeam } from "../../../../test/team-helpers";

let owner: TestAccount;
let teammate: TestAccount;

const seed = (source: string, tool: string) =>
  recordToolCall({
    organizationId: owner.organizationId,
    apiKeyId: null,
    callerUserId: null,
    source,
    tool,
    ok: true,
    durationMs: 1,
  });

const createMemory = (slug: string, visibility: "shared" | "private") =>
  call("/v1/memories", {
    method: "POST",
    cookie: owner.cookie,
    json: { slug, name: slug, type: "project", body: `body of ${slug}`, visibility },
  });

const namesIn = async (account: TestAccount) => {
  const summary = await body<ActivitySummaryView>(
    await call("/v1/activity/summary?days=7", { cookie: account.cookie }),
  );
  const calls = await body<Page<ActivityCallView>>(
    await call("/v1/activity/calls?limit=50", { cookie: account.cookie }),
  );
  const { bySource, topTools, recentMemories } = summary.data;
  return [
    ...bySource.map(({ name }) => name),
    ...topTools.map(({ name }) => name),
    ...recentMemories.map(({ name }) => name),
    ...calls.data.items.map(({ source, tool }) => `${source}.${tool}`),
  ].join(" ");
};

beforeAll(async () => {
  owner = await signUp("Activity Private Owner");
  teammate = await joinTeam(owner, "Activity Private Teammate");
  expect((await createMemory("demissao-joao", "private")).status).toBe(201);
  expect((await createMemory("team-notes", "shared")).status).toBe(201);
  upsertSource(owner.organizationId, { name: "gmail_owner", config: { kind: "google", services: ["gmail"] } });
  updateSourceOwner({ organizationId: owner.organizationId, name: "gmail_owner" }, owner.userId);
  upsertSource(owner.organizationId, { name: "linear", config: { kind: "google", services: ["docs"] } });
  seed("memories", "demissao-joao");
  seed("memories", "team-notes");
  seed("gmail_owner", "send_email");
  seed("linear", "search");
});

test("activity hides other users' private memories and connections", async () => {
  const seenByTeammate = await namesIn(teammate);
  expect(seenByTeammate).not.toContain("demissao-joao");
  expect(seenByTeammate).not.toContain("gmail_owner");
  expect(seenByTeammate).toContain("team-notes");
  expect(seenByTeammate).toContain("linear");
  const seenByOwner = await namesIn(owner);
  expect(seenByOwner).toContain("demissao-joao");
  expect(seenByOwner).toContain("gmail_owner");
});

const createSkill = (slug: string) =>
  call("/v1/skills", {
    method: "POST",
    cookie: owner.cookie,
    json: { slug, name: slug, body: `steps of ${slug}`, visibility: "private" },
  });

const remove = async (path: string) =>
  expect((await call(path, { method: "DELETE", cookie: owner.cookie })).status).toBe(200);

const callsOf = async (account: TestAccount) =>
  (await body<ActivitySummaryView>(await call("/v1/activity/summary?days=7", { cookie: account.cookie }))).data.calls;

test("deleting a private memory or skill keeps its slug hidden", async () => {
  expect((await createMemory("gone-memory", "private")).status).toBe(201);
  expect((await createSkill("gone-skill")).status).toBe(201);
  const before = await callsOf(teammate);
  seed("memories", "gone-memory");
  seed("skills", "gone-skill");
  await remove("/v1/memories/gone-memory");
  await remove("/v1/skills/gone-skill");
  expect(await callsOf(teammate)).toBe(before);
  expect(await namesIn(teammate)).not.toContain("gone-");
  const seenByOwner = await namesIn(owner);
  expect(seenByOwner).toContain("gone-memory");
  expect(seenByOwner).toContain("gone-skill");
  expect((await createMemory("gone-memory", "shared")).status).toBe(201);
  expect(await callsOf(teammate)).toBe(before);
});

test("an agent that deletes a private memory does not reveal it", async () => {
  const restore = withEnv("RUNELAY_ENABLE_EXECUTE", false);
  const gateway = await connectGateway((await createApiKey(owner, "cleaner")).key);
  await gateway.callTool({ name: "write_memory", arguments: { slug: "agent-gone", body: "x", visibility: "private" } });
  const deleted = await gateway.callTool({ name: "delete_memory", arguments: { slug: "agent-gone" } });
  await gateway.close();
  restore();
  expect(deleted.isError).toBeFalsy();
  expect(await namesIn(teammate)).not.toContain("agent-gone");
  expect(await namesIn(owner)).toContain("agent-gone");
});

test("sharing a private memory or skill shows its earlier calls", async () => {
  for (const slug of ["later-one", "later-bulk"]) {
    expect((await createMemory(slug, "private")).status).toBe(201);
    seed("memories", slug);
  }
  expect((await createSkill("later-skill")).status).toBe(201);
  seed("skills", "later-skill");
  expect(await namesIn(teammate)).not.toContain("later-");
  const patch = (path: string, json: Record<string, unknown>) =>
    call(path, { method: "PATCH", cookie: owner.cookie, json: { ...json, visibility: "shared" } });
  await patch("/v1/memories/later-one", {});
  await patch("/v1/memories/bulk/visibility", { slugs: ["later-bulk"] });
  await patch("/v1/skills/later-skill", {});
  const seen = await namesIn(teammate);
  for (const name of ["memories.later-one", "memories.later-bulk", "skills.later-skill"]) expect(seen).toContain(name);
});

test("the migration marks the earlier calls of items that are private", async () => {
  expect((await createMemory("old-private", "private")).status).toBe(201);
  seed("memories", "old-private");
  db.query("UPDATE tool_calls SET private_owner_id = NULL WHERE organization_id = ?").run(owner.organizationId);
  db.run(MIGRATIONS.find((sql) => sql.startsWith("UPDATE tool_calls SET private_owner_id")) ?? "");
  await remove("/v1/memories/old-private");
  expect(await namesIn(teammate)).not.toContain("old-private");
});
