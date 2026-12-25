import { afterEach, beforeAll, describe, expect, mock, spyOn, test } from "bun:test";
import type { BulkUpdateView, MemoryFolderView, MemoryListItemView, MemoryView, Page } from "@runelay/shared";
import { db } from "@/db/connection";
import {
  deleteFolderRow,
  describeFolderSlot,
  findFolder,
  findFolderByRef,
  findFolderView,
  insertFolder,
  listFolders,
  updateFolderRow,
} from "@/modules/memory-folders/repositories/memory-folder.repository";
import {
  createMemoryFolder,
  deleteMemoryFolder,
  ensureMemoryFolder,
  resolveMemoryFolder,
  updateMemoryFolder,
} from "@/modules/memory-folders/services/memory-folder.service";
import { withQueryFault } from "../../../../test/db-fault-helpers";
import { body, call, signUp, type TestAccount } from "../../../../test/helpers";
import { joinTeam } from "../../../../test/team-helpers";

let owner: TestAccount;
let teammate: TestAccount;

const folder = async (account: TestAccount, json: Record<string, unknown>) => {
  const response = await call("/v1/memory-folders", { method: "POST", cookie: account.cookie, json });
  return { status: response.status, ...(await body<MemoryFolderView>(response)) };
};

const patchFolder = async (account: TestAccount, id: string, json: Record<string, unknown>) => {
  const response = await call(`/v1/memory-folders/${id}`, { method: "PATCH", cookie: account.cookie, json });
  return { status: response.status, ...(await body<MemoryFolderView>(response)) };
};

const memory = (account: TestAccount, slug: string, extra: Record<string, unknown> = {}) =>
  call("/v1/memories", {
    method: "POST",
    cookie: account.cookie,
    json: { slug, name: slug, type: "project", body: `notes about ${slug}`, ...extra },
  });

const folders = async (account: TestAccount) =>
  (await body<MemoryFolderView[]>(await call("/v1/memory-folders", { cookie: account.cookie }))).data;

const slugs = async (account: TestAccount, query: string) =>
  (await body<Page<MemoryListItemView>>(await call(`/v1/memories?${query}`, { cookie: account.cookie }))).data.items
    .map((item) => item.slug)
    .sort();

beforeAll(async () => {
  owner = await signUp("Folder Owner");
  teammate = await joinTeam(owner, "Folder Teammate");
});

afterEach(() => {
  mock.restore();
});

describe("memory folder routes", () => {
  test("require authentication", async () => {
    expect((await call("/v1/memory-folders")).status).toBe(401);
  });

  test("create, nest one level, place and validate names", async () => {
    const work = await folder(owner, { name: "Work", color: "blue" });
    expect(work.status).toBe(201);
    expect(work.data).toMatchObject({ name: "Work", color: "blue", parentId: null, position: 0, memoryCount: 0 });
    const life = await folder(teammate, { name: "Life", color: "green" });
    expect(life.data.position).toBe(1);
    const child = await folder(owner, { name: "Clients", color: "pink", parentId: work.data.id });
    expect(child.data).toMatchObject({ parentId: work.data.id, position: 0 });
    const placed = await folder(owner, { name: "Archive", color: "gray", position: 9 });
    expect(placed.data.position).toBe(9);

    const deep = await folder(owner, { name: "Deep", color: "red", parentId: child.data.id });
    expect(deep.status).toBe(400);
    expect(deep.error?.message).toContain("raiz");
    const orphan = await folder(owner, { name: "Orphan", color: "red", parentId: "missing" });
    expect(orphan.status).toBe(404);
    expect(orphan.error?.code).toBe("MEMORY_FOLDER_NOT_FOUND");
    const taken = await folder(owner, { name: "work", color: "red" });
    expect(taken.status).toBe(409);
    expect(taken.error?.message).toContain("work");
    expect((await folder(owner, { name: "Clients", color: "red" })).status).toBe(201);
    expect((await folder(owner, { name: "", color: "red" })).status).toBe(400);
    expect((await folder(owner, { name: "Bad", color: "black" })).status).toBe(400);

    const listed = await folders(teammate);
    expect(listed.map((item) => item.name)).toEqual(["Clients", "Work", "Life", "Archive", "Clients"]);
  });

  test("update renames, recolors, moves and guards nesting", async () => {
    const parent = await folder(owner, { name: "Parent", color: "yellow" });
    const kid = await folder(owner, { name: "Kid", color: "teal", parentId: parent.data.id });
    const loose = await folder(owner, { name: "Loose", color: "orange" });

    const renamed = await patchFolder(owner, loose.data.id, { name: "Tidy", color: "purple", position: 4 });
    expect(renamed.data).toMatchObject({ name: "Tidy", color: "purple", position: 4 });
    const moved = await patchFolder(owner, loose.data.id, { parentId: parent.data.id });
    expect(moved.data.parentId).toBe(parent.data.id);
    const back = await patchFolder(owner, loose.data.id, { parentId: null });
    expect(back.data.parentId).toBeNull();
    expect((await patchFolder(owner, loose.data.id, { color: "red" })).data.color).toBe("red");

    expect((await patchFolder(owner, loose.data.id, { parentId: loose.data.id })).status).toBe(400);
    expect((await patchFolder(owner, loose.data.id, { parentId: kid.data.id })).status).toBe(400);
    const withChildren = await patchFolder(owner, parent.data.id, { parentId: loose.data.id });
    expect(withChildren.status).toBe(400);
    expect(withChildren.error?.message).toContain("subpastas");
    expect((await patchFolder(owner, kid.data.id, { name: "kid" })).status).toBe(200);
    expect((await patchFolder(owner, loose.data.id, { name: "parent" })).status).toBe(409);
    expect((await patchFolder(owner, "missing", { name: "x" })).status).toBe(404);
    expect((await patchFolder(owner, loose.data.id, {})).status).toBe(400);
  });

  test("delete unfiles memories and lifts subfolders to the root", async () => {
    const top = await folder(owner, { name: "Doomed", color: "red" });
    const sub = await folder(owner, { name: "Survivor", color: "blue", parentId: top.data.id });
    const clash = await folder(owner, { name: "Life", color: "green", parentId: top.data.id });
    expect((await memory(owner, "doomed-note", { folderId: top.data.id })).status).toBe(201);
    expect((await memory(owner, "survivor-note", { folderId: sub.data.id })).status).toBe(201);

    const removed = await call(`/v1/memory-folders/${top.data.id}`, { method: "DELETE", cookie: teammate.cookie });
    expect(removed.status).toBe(200);
    const doomed = await body<MemoryView>(await call("/v1/memories/doomed-note", { cookie: owner.cookie }));
    expect(doomed.data.folderId).toBeNull();
    const listed = await folders(owner);
    expect(listed.find((item) => item.id === sub.data.id)).toMatchObject({ parentId: null, memoryCount: 1 });
    expect(listed.find((item) => item.id === clash.data.id)).toMatchObject({ name: "Doomed / Life", parentId: null });
    expect((await call(`/v1/memory-folders/${top.data.id}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(
      404,
    );
  });
});

describe("memories in folders", () => {
  let research: MemoryFolderView;
  let papers: MemoryFolderView;

  beforeAll(async () => {
    research = (await folder(owner, { name: "Research", color: "purple" })).data;
    papers = (await folder(owner, { name: "Papers", color: "teal", parentId: research.id })).data;
    await memory(owner, "quantum-root", { folderId: research.id });
    await memory(owner, "quantum-paper", { folderId: papers.id });
    await memory(owner, "quantum-loose");
    await memory(teammate, "quantum-secret", { folderId: research.id, visibility: "private" });
  });

  test("create and patch carry the folder id", async () => {
    const created = await body<MemoryView>(await memory(owner, "filed-note", { folderId: papers.id }));
    expect(created.data.folderId).toBe(papers.id);
    const refused = await memory(owner, "lost-note", { folderId: "missing" });
    expect(refused.status).toBe(404);
    expect((await body(refused)).error?.code).toBe("MEMORY_FOLDER_NOT_FOUND");
    const patch = (json: Record<string, unknown>) =>
      call("/v1/memories/filed-note", { method: "PATCH", cookie: owner.cookie, json });
    expect((await body<MemoryView>(await patch({ folderId: research.id }))).data.folderId).toBe(research.id);
    expect((await body<MemoryView>(await patch({ folderId: null }))).data.folderId).toBeNull();
    expect((await patch({ folderId: "missing" })).status).toBe(404);
  });

  test("list filters by folder on the server, children included, with search and visibility", async () => {
    expect(await slugs(owner, `folder=${research.id}`)).toEqual(["quantum-paper", "quantum-root"]);
    expect(await slugs(teammate, `folder=${research.id}`)).toEqual(["quantum-paper", "quantum-root", "quantum-secret"]);
    expect(await slugs(owner, `folder=${papers.id}`)).toEqual(["quantum-paper"]);
    expect(await slugs(owner, "folder=none&query=quantum")).toEqual(["quantum-loose"]);
    expect(await slugs(teammate, `folder=${research.id}&visibility=private`)).toEqual(["quantum-secret"]);
    const page = await body<Page<MemoryListItemView>>(
      await call(`/v1/memories?folder=${research.id}&query=quantum&limit=1`, { cookie: owner.cookie }),
    );
    expect(page.data.items).toHaveLength(1);
    expect(page.data.total).toBe(2);
    expect(page.data.items[0]?.folderId).not.toBeUndefined();
  });

  test("pages through ties across subfolders in a stable order, inside the organization", async () => {
    const outsider = await signUp("Folder Outsider");
    const root = (await folder(owner, { name: "Ties", color: "red" })).data;
    const left = (await folder(owner, { name: "Left", color: "red", parentId: root.id })).data;
    const right = (await folder(owner, { name: "Right", color: "red", parentId: root.id })).data;
    const empty = (await folder(owner, { name: "Hollow", color: "red" })).data;
    const filed = [right, root, left, root, right, left].map(({ id }, index) => ({ slug: `tie-${index}`, id }));
    for (const { slug, id } of filed) await memory(owner, slug, { folderId: id });
    await memory(outsider, "tie-foreign");
    db.query("UPDATE memories SET folder_id = ? WHERE slug = 'tie-foreign'").run(left.id);
    const list = async (account: TestAccount, query: string) =>
      (await body<Page<MemoryListItemView>>(await call(`/v1/memories?${query}`, { cookie: account.cookie }))).data;
    const pages = async (query: string) => {
      const found: string[] = [];
      for (let cursor: number | null = 0; cursor !== null; ) {
        const page: Page<MemoryListItemView> = await list(owner, `folder=${root.id}&limit=2&cursor=${cursor}${query}`);
        expect(page.total).toBe(filed.length);
        found.push(...page.items.map(({ slug }) => slug));
        cursor = page.nextCursor;
      }
      return found;
    };
    const tie = (pinned: number) =>
      db.query("UPDATE memories SET pinned = ?, updated_at = '2026-01-01' WHERE slug LIKE 'tie-%'").run(pinned);
    const byFolder = [root, left, right]
      .map(({ id }) => id)
      .sort()
      .flatMap((id) => filed.filter((item) => item.id === id).map(({ slug }) => slug));

    tie(0);
    expect(await pages("")).toEqual(byFolder);
    expect((await pages("&query=tie")).sort()).toEqual(filed.map(({ slug }) => slug));
    tie(1);
    expect(await pages("&pinned=true")).toEqual(filed.map(({ slug }) => slug).reverse());
    expect(await list(owner, `folder=${empty.id}`)).toEqual({ items: [], total: 0, nextCursor: null });
    expect((await list(outsider, `folder=${root.id}`)).total).toBe(0);
    expect((await list(outsider, `folder=${left.id}`)).items.map(({ slug }) => slug)).toEqual(["tie-foreign"]);
  });

  test("folder counts respect the viewer", async () => {
    const mine = (await folders(owner)).find((item) => item.id === research.id);
    const theirs = (await folders(teammate)).find((item) => item.id === research.id);
    expect(mine?.memoryCount).toBe(1);
    expect(theirs?.memoryCount).toBe(2);
  });

  test("bulk move touches only memories the viewer sees", async () => {
    const move = async (account: TestAccount, json: Record<string, unknown>) => {
      const response = await call("/v1/memories/bulk/folder", { method: "POST", cookie: account.cookie, json });
      return { status: response.status, ...(await body<BulkUpdateView>(response)) };
    };
    const moved = await move(owner, { slugs: ["quantum-loose", "quantum-secret", "ghost"], folderId: papers.id });
    expect(moved.data).toEqual({ updated: 1 });
    expect(await slugs(teammate, `folder=${research.id}`)).toEqual([
      "quantum-loose",
      "quantum-paper",
      "quantum-root",
      "quantum-secret",
    ]);
    expect((await move(owner, { slugs: ["quantum-loose"], folderId: null })).data).toEqual({ updated: 1 });
    expect(await slugs(owner, "folder=none&query=quantum")).toEqual(["quantum-loose"]);
    expect((await move(owner, { slugs: ["quantum-loose"], folderId: "missing" })).status).toBe(404);
    expect((await move(owner, { slugs: [], folderId: null })).status).toBe(400);
  });

  test("graph nodes carry folder ids and the folders come along", async () => {
    const { data } = await body<{ nodes: { slug: string; folderId: string | null }[]; folders: MemoryFolderView[] }>(
      await call("/v1/memories/graph", { cookie: owner.cookie }),
    );
    expect(data.nodes.find((node) => node.slug === "quantum-paper")?.folderId).toBe(papers.id);
    expect(data.folders.map((item) => item.id)).toContain(research.id);
  });
});

describe("folder services", () => {
  test("resolve by id or name, preferring root folders", () => {
    const org = owner.organizationId;
    const root = createMemoryFolder(org, { name: "Shared Name", color: "gray" });
    const holder = createMemoryFolder(org, { name: "Holder", color: "gray" });
    createMemoryFolder(org, { name: "shared name", color: "gray", parentId: holder.data?.id });
    expect(resolveMemoryFolder(org, "SHARED NAME").data?.id).toBe(root.data?.id ?? "");
    expect(resolveMemoryFolder(org, holder.data?.id ?? "").data?.name).toBe("Holder");
    const missing = resolveMemoryFolder(org, "Nope");
    expect(missing.error?.code).toBe("MEMORY_FOLDER_NOT_FOUND");
    expect(missing.error?.message).toContain("Holder");
    expect(resolveMemoryFolder(crypto.randomUUID(), "Nope").error?.message).toContain("ainda não tem pastas");
    expect(ensureMemoryFolder(org, null).data).toBeNull();
  });

  test("every repository function returns STORAGE_FAILED", () => {
    const org = owner.organizationId;
    spyOn(db, "query").mockImplementation(() => {
      throw new Error("disk on fire");
    });
    const results = [
      listFolders(org),
      findFolderView(org, "x"),
      findFolderByRef(org, "x"),
      findFolder(org, "x"),
      describeFolderSlot(org, "x", null, "x"),
      insertFolder(org, "x", { name: "x", color: "gray" }),
      updateFolderRow(org, "x", { name: "x" }),
      deleteFolderRow(org, "x"),
      createMemoryFolder(org, { name: "x", color: "gray", parentId: "p" }),
      createMemoryFolder(org, { name: "x", color: "gray" }),
      updateMemoryFolder(org, "x", { name: "x" }),
      deleteMemoryFolder(org, "x"),
      resolveMemoryFolder(org, "x"),
      ensureMemoryFolder(org, "x"),
    ];
    for (const result of results) expect(result.error?.code).toBe("STORAGE_FAILED");
  });

  test("storage failures midway surface as STORAGE_FAILED", () => {
    const org = owner.organizationId;
    const base = createMemoryFolder(org, { name: "Fault Base", color: "gray" });
    const id = base.data?.id ?? "";
    const insert = withQueryFault(
      (sql) => sql.startsWith("INSERT INTO memory_folders"),
      () => createMemoryFolder(org, { name: "Fault Insert", color: "gray" }),
    );
    expect(insert.error?.code).toBe("STORAGE_FAILED");
    const view = withQueryFault(
      (sql) => sql.includes("AS memoryCount") && sql.includes("f.id = ?"),
      () => createMemoryFolder(org, { name: "Fault View", color: "gray" }),
    );
    expect(view.error?.code).toBe("STORAGE_FAILED");
    const update = withQueryFault(
      (sql) => sql.startsWith("UPDATE memory_folders SET name = COALESCE"),
      () => updateMemoryFolder(org, id, { color: "red" }),
    );
    expect(update.error?.code).toBe("STORAGE_FAILED");
    const placement = withQueryFault(
      (sql) => sql.includes("COALESCE(parent_id, '') = ?"),
      () => updateMemoryFolder(org, id, { name: "Renamed" }),
    );
    expect(placement.error?.code).toBe("STORAGE_FAILED");
    const names = withQueryFault(
      (sql) => sql.includes("ORDER BY f.position"),
      () => resolveMemoryFolder(org, "nothing-like-this"),
    );
    expect(names.error?.code).toBe("STORAGE_FAILED");
    const gone = withQueryFault(
      (sql) => sql.includes("AS memoryCount") && sql.includes("f.id = ?"),
      () => updateMemoryFolder(org, id, { color: "blue" }),
      () => ({ get: () => null }),
    );
    expect(gone.error?.code).toBe("MEMORY_FOLDER_NOT_FOUND");
  });
});
