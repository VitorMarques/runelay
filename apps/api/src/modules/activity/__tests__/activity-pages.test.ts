import { beforeAll, expect, test } from "bun:test";
import type { ActivityCallsInput, MemoryFolderView } from "@runelay/shared";
import { listActivityCalls, recordToolCall } from "@/modules/activity/repositories/activity.repository";
import { updateSourceOwner, upsertSource } from "@/modules/sources/repositories/source.repository";
import { withQueryFault } from "../../../../test/db-fault-helpers";
import { body, call, signUp } from "../../../../test/helpers";
import { createRole, joinTeam } from "../../../../test/team-helpers";

interface PageCase {
  name: string;
  cursor: number;
  limit: number;
  tools: string[];
  nextCursor: number | null;
}

interface FilterCase {
  filter: Omit<ActivityCallsInput, "cursor" | "limit">;
  tools: string[];
}

const organizationId = "activity-pages-org";
const ownerId = "activity-pages-owner";
const viewerId = "activity-pages-viewer";

const seed = (source: string, tool: string, ok = true, apiKeyId: string | null = null, organization = organizationId) =>
  expect(
    recordToolCall({ organizationId: organization, apiKeyId, callerUserId: null, source, tool, ok, durationMs: 1 })
      .error,
  ).toBeNull();

const inspect = (input: ActivityCallsInput, viewer: string | null = viewerId, organization = organizationId) => {
  const queries: string[] = [];
  const result = withQueryFault(
    (sql) => {
      queries.push(sql);
      return false;
    },
    () => listActivityCalls(organization, input, viewer),
  );
  if (result.error) throw new Error(result.error.message);
  const { items, total, nextCursor } = result.data;
  return {
    tools: items.map(({ tool }) => tool),
    total,
    nextCursor,
    counted: queries.some((sql) => sql.includes("COUNT(*)")),
    queries: queries.length,
  };
};

beforeAll(() => {
  upsertSource(organizationId, { name: "private_source", config: { kind: "google", services: ["gmail"] } });
  updateSourceOwner({ organizationId, name: "private_source" }, ownerId);
  seed("github", "one", true, "key-a");
  seed("github", "two", false, "key-a");
  seed("linear", "three", true, "key-b");
  seed("linear", "four");
  seed("github", "five");
  seed("private_source", "hidden_one");
  seed("private_source", "hidden_two", false, "key-a");
  seed("github", "foreign", true, "key-a", "activity-pages-other-org");
});

const pageCases: PageCase[] = [
  { name: "short first page", cursor: 0, limit: 6, tools: ["five", "four", "three", "two", "one"], nextCursor: null },
  { name: "short last page", cursor: 3, limit: 3, tools: ["two", "one"], nextCursor: null },
  { name: "full first page", cursor: 0, limit: 2, tools: ["five", "four"], nextCursor: 2 },
  { name: "full middle page", cursor: 2, limit: 2, tools: ["three", "two"], nextCursor: 4 },
  { name: "full last page", cursor: 3, limit: 2, tools: ["two", "one"], nextCursor: null },
  { name: "empty page at the end", cursor: 5, limit: 2, tools: [], nextCursor: null },
  { name: "empty page past the end", cursor: 50, limit: 2, tools: [], nextCursor: null },
];

test.each(pageCases)("$name keeps the total and next cursor", ({ cursor, limit, tools, nextCursor }) => {
  const counted = tools.length === limit || tools.length === 0;
  expect(inspect({ cursor, limit })).toEqual({ tools, total: 5, nextCursor, counted, queries: counted ? 2 : 1 });
});

const filterCases: FilterCase[] = [
  { filter: { keyId: "key-a" }, tools: ["two", "one"] },
  { filter: { source: "linear" }, tools: ["four", "three"] },
  { filter: { status: "ok" }, tools: ["five", "four", "three", "one"] },
  { filter: { status: "error" }, tools: ["two"] },
  { filter: { query: "GITHUB" }, tools: ["five", "two", "one"] },
  { filter: { keyId: "key-a", source: "github", status: "ok", query: "on" }, tools: ["one"] },
  { filter: { query: "%" }, tools: [] },
  { filter: { source: "private_source" }, tools: [] },
];

test.each(filterCases)("$filter gives the same total with or without counting", ({ filter, tools }) => {
  const total = tools.length;
  expect(inspect({ ...filter, cursor: 0, limit: 10 })).toEqual({
    tools,
    total,
    nextCursor: null,
    counted: false,
    queries: 1,
  });
  expect(inspect({ ...filter, cursor: 50, limit: 10 })).toMatchObject({ tools: [], total, counted: true });
});

test("counts private calls only for their owner", () => {
  const owned = inspect({ source: "private_source", cursor: 0, limit: 10 }, ownerId);
  expect(owned).toMatchObject({ tools: ["hidden_two", "hidden_one"], total: 2, counted: false });
  expect(inspect({ cursor: 0, limit: 10 }, ownerId).total).toBe(7);
  expect(inspect({ cursor: 0, limit: 10 }, null).total).toBe(5);
});

test("short pages leave out restricted folders and private memories", async () => {
  const owner = await signUp("Pages Owner");
  const member = await joinTeam(owner, "Pages Member");
  const { data: role } = await createRole(owner, "Pages Insider", ["memories.write"]);
  const insider = await joinTeam(owner, "Pages Insider", role.id);
  const send = (path: string, method: string, json?: unknown) => call(path, { method, cookie: owner.cookie, json });
  const makeFolder = async (name: string, parentId?: string) =>
    (await body<MemoryFolderView>(await send("/v1/memory-folders", "POST", { name, color: "red", parentId }))).data;
  const vault = await makeFolder("Vault");
  const child = await makeFolder("Payroll", vault.id);
  const memories = [
    { slug: "open-note" },
    { slug: "vault-note", folderId: vault.id },
    { slug: "child-note", folderId: child.id },
    { slug: "gone-note", folderId: vault.id },
    { slug: "private-note", visibility: "private" },
  ];
  for (const memory of memories) {
    const created = await send("/v1/memories", "POST", { name: memory.slug, type: "project", body: "x", ...memory });
    expect(created.status).toBe(201);
    seed("memories", memory.slug, true, null, owner.organizationId);
  }
  expect((await send(`/v1/memory-folders/${vault.id}/access`, "PATCH", { roleIds: [role.id] })).status).toBe(200);
  expect((await send("/v1/memories/gone-note", "DELETE")).status).toBe(200);

  const views = [
    { viewer: owner.userId, tools: ["private-note", "gone-note", "child-note", "vault-note", "open-note"] },
    { viewer: insider.userId, tools: ["gone-note", "child-note", "vault-note", "open-note"] },
    { viewer: member.userId, tools: ["open-note"] },
    { viewer: null, tools: ["open-note"] },
  ];
  for (const { viewer, tools } of views) {
    const total = tools.length;
    const pageOf = (cursor: number) => inspect({ cursor, limit: 10 }, viewer, owner.organizationId);
    expect(pageOf(0)).toEqual({ tools, total, nextCursor: null, counted: false, queries: 1 });
    expect(pageOf(50)).toMatchObject({ tools: [], total, counted: true });
  }
});
