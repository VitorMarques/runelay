import { beforeAll, expect, test } from "bun:test";
import type { ListMemoriesInput, MemoryFolderView } from "@runelay/shared";
import { listMemories } from "@/modules/memories/repositories/memory.repository";
import { withQueryFault } from "../../../../test/db-fault-helpers";
import { body, call, signUp, type TestAccount } from "../../../../test/helpers";
import { createRole, joinTeam } from "../../../../test/team-helpers";

interface PageCase {
  name: string;
  cursor: number;
  limit: number;
  size: number;
  nextCursor: number | null;
}

interface FilterCase {
  filter: Omit<ListMemoriesInput, "cursor" | "limit">;
  slugs: string[];
}

let owner: TestAccount;
let member: TestAccount;
let insider: TestAccount;
let vault: MemoryFolderView;

const inspect = (input: ListMemoriesInput, viewer: string | null = member.userId) => {
  const queries: string[] = [];
  const result = withQueryFault(
    (sql) => {
      queries.push(sql);
      return false;
    },
    () => listMemories(owner.organizationId, input, viewer),
  );
  if (result.error) throw new Error(result.error.message);
  const { items, total, nextCursor } = result.data;
  return {
    slugs: items.map(({ slug }) => slug),
    total,
    nextCursor,
    counted: queries.some((sql) => sql.startsWith("SELECT COUNT(*) AS total")),
    queries: queries.length,
  };
};

beforeAll(async () => {
  owner = await signUp("Pages Owner");
  member = await joinTeam(owner, "Pages Member");
  const { data: role } = await createRole(owner, "Pages Insider", ["memories.write"]);
  insider = await joinTeam(owner, "Pages Insider", role.id);
  const send = (path: string, method: string, json: unknown) => call(path, { method, cookie: owner.cookie, json });
  const makeFolder = async (name: string, parentId?: string) =>
    (await body<MemoryFolderView>(await send("/v1/memory-folders", "POST", { name, color: "red", parentId }))).data;
  vault = await makeFolder("Vault");
  const child = await makeFolder("Payroll", vault.id);
  const memories = [
    { slug: "open-one", type: "user", pinned: true },
    { slug: "open-two", type: "user" },
    { slug: "open-three", body: "wombat" },
    { slug: "open-four", body: "wombat" },
    { slug: "open-five" },
    { slug: "vault-note", folderId: vault.id, body: "wombat" },
    { slug: "child-note", folderId: child.id },
    { slug: "private-note", visibility: "private", body: "wombat" },
  ];
  for (const memory of memories) {
    const created = await send("/v1/memories", "POST", { name: memory.slug, type: "project", body: "x", ...memory });
    expect(created.status).toBe(201);
  }
  expect((await send(`/v1/memory-folders/${vault.id}/access`, "PATCH", { roleIds: [role.id] })).status).toBe(200);
  const outsider = await signUp("Pages Outsider");
  const foreign = await call("/v1/memories", {
    method: "POST",
    cookie: outsider.cookie,
    json: { slug: "foreign-note", name: "foreign-note", type: "user", body: "wombat" },
  });
  expect(foreign.status).toBe(201);
});

const pageCases: PageCase[] = [
  { name: "short first page", cursor: 0, limit: 6, size: 5, nextCursor: null },
  { name: "short last page", cursor: 3, limit: 3, size: 2, nextCursor: null },
  { name: "full first page", cursor: 0, limit: 2, size: 2, nextCursor: 2 },
  { name: "full middle page", cursor: 2, limit: 2, size: 2, nextCursor: 4 },
  { name: "full last page", cursor: 3, limit: 2, size: 2, nextCursor: null },
  { name: "empty page at the end", cursor: 5, limit: 2, size: 0, nextCursor: null },
  { name: "empty page past the end", cursor: 50, limit: 2, size: 0, nextCursor: null },
];

test.each(pageCases)("$name keeps the total and next cursor", ({ cursor, limit, size, nextCursor }) => {
  const counted = size === limit || size === 0;
  const { slugs, ...page } = inspect({ cursor, limit });
  expect(slugs).toEqual(inspect({ cursor: 0, limit: 10 }).slugs.slice(cursor, cursor + limit));
  expect(page).toEqual({ total: 5, nextCursor, counted, queries: counted ? 2 : 1 });
});

const filterCases: FilterCase[] = [
  { filter: { type: "user" }, slugs: ["open-one", "open-two"] },
  { filter: { pinned: "true" }, slugs: ["open-one"] },
  { filter: { visibility: "private" }, slugs: [] },
  { filter: { query: "wombat" }, slugs: ["open-four", "open-three"] },
  { filter: { query: "wombat", type: "user" }, slugs: [] },
  { filter: { folder: "none", pinned: "false" }, slugs: ["open-five", "open-four", "open-three", "open-two"] },
];

test.each(filterCases)("$filter gives the same total with or without counting", ({ filter, slugs }) => {
  const total = slugs.length;
  const { slugs: found, ...page } = inspect({ ...filter, cursor: 0, limit: 10 });
  expect(found.toSorted()).toEqual(slugs);
  expect(page).toEqual({ total, nextCursor: null, counted: false, queries: 1 });
  expect(inspect({ ...filter, cursor: 50, limit: 10 })).toMatchObject({ slugs: [], total, counted: true });
});

test("short pages leave out restricted folders and private memories", () => {
  const views = [
    { viewer: owner.userId, total: 8, inVault: 2, matches: 4 },
    { viewer: insider.userId, total: 7, inVault: 2, matches: 3 },
    { viewer: member.userId, total: 5, inVault: 0, matches: 2 },
    { viewer: null, total: 5, inVault: 0, matches: 2 },
  ];
  for (const { viewer, total, inVault, matches } of views) {
    for (const [filter, expected] of [
      [{}, total],
      [{ folder: vault.id }, inVault],
      [{ query: "wombat" }, matches],
    ] as const) {
      const short = inspect({ ...filter, cursor: 0, limit: 10 }, viewer);
      expect(short).toMatchObject({ total: expected, counted: false });
      expect(short.slugs).toHaveLength(expected);
      expect(inspect({ ...filter, cursor: 50, limit: 10 }, viewer)).toMatchObject({ total: expected, counted: true });
    }
  }
});
