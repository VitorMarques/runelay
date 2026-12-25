import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  type ActivityUsageView,
  type AuditEventView,
  BUILT_IN_ROLE_PERMISSIONS,
  type ContextBriefView,
  type ImportResultView,
  type MemoryFolderView,
  type MemoryGraphView,
  type MemoryHealthView,
  type MemoryView,
  type Page,
  type SourceView,
} from "@runelay/shared";
import { db } from "@/db/connection";
import { recordToolCall } from "@/modules/activity/repositories/activity.repository";
import { BRIEF_MAX_CHARS } from "@/modules/context/constants/context.constants";
import { pinnedInstructions } from "@/modules/context/services/context.service";
import { MEMORY_MOVE_HIDES_MESSAGE, MEMORY_MOVE_OPENS_MESSAGE } from "@/modules/memories/constants/memory.constants";
import {
  FOLDER_ACCESS_OWN_ROLE_MESSAGE,
  FOLDER_ACCESS_ROLES_MESSAGE,
  FOLDER_ACCESS_ROOT_MESSAGE,
  FOLDER_MOVE_IN_FORBIDDEN_MESSAGE,
  FOLDER_MOVE_OUT_FORBIDDEN_MESSAGE,
  FOLDER_RESTRICTED_DELETE_MESSAGE,
  FOLDER_RESTRICTED_MOVE_MESSAGE,
} from "@/modules/memory-folders/constants/memory-folder.constants";
import { findFolderView, listFolders } from "@/modules/memory-folders/repositories/memory-folder.repository";
import { ROLE_FOLDER_ESCALATION_MESSAGE } from "@/modules/organizations/constants/role.constants";
import { upsertSource } from "@/modules/sources/repositories/source.repository";
import { withQueryFaultAsync } from "../../../../test/db-fault-helpers";
import { connectGateway, textOf } from "../../../../test/gateway-helpers";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { withEnv } from "../../../../test/sources-helpers";
import { changeRole, createRole, invite, joinTeam, memberIdOf } from "../../../../test/team-helpers";

type Auth = { cookie: string } | { bearer: string };

let owner: TestAccount;
let admin: TestAccount;
let member: TestAccount;
let viewer: TestAccount;
let insider: TestAccount;
let insiderRole: string;
let ownerlessKey: string;
let vault: MemoryFolderView;
let vaultChild: MemoryFolderView;
let open: MemoryFolderView;
let restoreExecute: () => void;

const as = ({ cookie }: TestAccount): Auth => ({ cookie });

const send = async <T>(auth: Auth, path: string, method = "GET", json?: unknown) => {
  const response = await call(path, { method, ...auth, json });
  return { status: response.status, ...(await body<T>(response)) };
};

const makeFolder = async (name: string, parentId?: string) =>
  (await send<MemoryFolderView>(as(owner), "/v1/memory-folders", "POST", { name, color: "red", parentId })).data;

const restrict = (auth: Auth, id: string, roleIds: string[] | null) =>
  send<MemoryFolderView>(auth, `/v1/memory-folders/${id}/access`, "PATCH", { roleIds });

const makeMemory = async (slug: string, fields: Record<string, unknown> = {}, auth: Auth = as(owner)) => {
  const created = await send(auth, "/v1/memories", "POST", {
    slug,
    name: `Name ${slug}`,
    type: "project",
    body: "zircon plan",
    ...fields,
  });
  expect(created.status).toBe(201);
};

const read = (auth: Auth, slug: string) => send<MemoryView>(auth, `/v1/memories/${slug}`);

const ownKeyLess = async () => {
  const created = await createApiKey(owner, "ownerless");
  db.query("DELETE FROM api_key_owners WHERE key_id = ?").run(created.id);
  return created.key;
};

const surfaces = [
  "/v1/memories?limit=100",
  "/v1/memories?query=zircon",
  "/v1/memories/graph",
  "/v1/memories/health?days=7",
  "/v1/memories/open-note",
  "/v1/context/search?query=zircon&limit=20",
  "/v1/context/brief",
  "/v1/context/brief?scope=index",
  "/v1/memory-folders",
  "/v1/sources",
  "/v1/activity/summary?days=7",
  "/v1/activity/calls?limit=100",
];

const seenBy = async (auth: Auth) => {
  const texts = await Promise.all(surfaces.map(async (path) => (await call(path, auth)).text()));
  return texts.join("\n");
};

const track = (tool: string, account = owner) =>
  recordToolCall({
    organizationId: owner.organizationId,
    apiKeyId: null,
    callerUserId: account.userId,
    source: "memories",
    tool,
    ok: true,
    durationMs: 1,
  });

beforeAll(async () => {
  restoreExecute = withEnv("RUNELAY_ENABLE_EXECUTE", false);
  owner = await signUp("Folder Owner");
  admin = await joinTeam(owner, "Folder Admin", "admin");
  member = await joinTeam(owner, "Folder Member");
  viewer = await joinTeam(owner, "Folder Viewer", "viewer");
  insiderRole = (await createRole(owner, "Insider", ["memories.write", "memories.delete", "folders.manage"])).data.id;
  insider = await joinTeam(owner, "Folder Insider", insiderRole);
  ownerlessKey = await ownKeyLess();
  vault = await makeFolder("Vault");
  vaultChild = await makeFolder("Payroll", vault.id);
  open = await makeFolder("Open");
  await makeMemory("secret-root", { folderId: vault.id, pinned: true });
  await makeMemory("secret-child", { folderId: vaultChild.id, body: "zircon plan [[open-note]]" });
  await makeMemory("open-note", { folderId: open.id });
  upsertSource(owner.organizationId, { name: "linear", config: { kind: "google", services: ["docs"] } });
  await send(as(owner), "/v1/sources/bulk/context", "POST", {
    names: ["linear"],
    memories: ["secret-root", "open-note"],
  });
  track("secret-root");
  track("secret-child");
  track("open-note");
  expect((await restrict(as(owner), vault.id, [insiderRole])).data.roleIds).toEqual([insiderRole]);
});

afterAll(() => restoreExecute());

describe("reads", () => {
  test("a member, a viewer and an ownerless key never see a restricted folder", async () => {
    for (const auth of [as(member), as(viewer), { bearer: ownerlessKey }]) {
      const seen = await seenBy(auth);
      expect(seen).toContain("open-note");
      for (const hidden of ["secret-root", "secret-child", "Vault", "Payroll", vault.id, vaultChild.id])
        expect(seen).not.toContain(hidden);
      for (const path of ["secret-root", "secret-child"]) expect((await read(auth, path)).status).toBe(404);
      expect((await send(auth, "/v1/memories/secret-root/versions")).data).toEqual([]);
      const scoped = await send<Page<unknown>>(auth, `/v1/memories?folder=${vault.id}`);
      expect(scoped.data.total).toBe(0);
      expect((await send<Page<unknown>>(auth, "/v1/memories")).data.total).toBe(1);
    }
  });

  test("the owner, an admin and a listed role see everything", async () => {
    for (const account of [owner, admin, insider]) {
      const seen = await seenBy(as(account));
      for (const slug of ["secret-root", "secret-child", "Vault", "Payroll"]) expect(seen).toContain(slug);
      expect((await read(as(account), "secret-child")).status).toBe(200);
    }
    const folders = await send<MemoryFolderView[]>(as(insider), "/v1/memory-folders");
    expect(folders.data.find(({ id }) => id === vaultChild.id)?.roleIds).toEqual([insiderRole]);
    expect(folders.data.find(({ id }) => id === open.id)?.roleIds).toBeNull();
  });

  test("an unknown and a hidden folder get the same refusal, without the hidden name", async () => {
    for (const path of ["/v1/context/search?query=zircon&folder=Vault", "/v1/context/brief?folder=Payroll"]) {
      const refused = await send(as(member), path);
      expect(refused.error?.code).toBe("MEMORY_FOLDER_NOT_FOUND");
      expect(refused.error?.message).toContain("Pastas disponíveis: Open.");
    }
  });

  test("links, graph, health and linked context count only what the viewer sees", async () => {
    const forMember = await read(as(member), "open-note");
    expect(forMember.data).toMatchObject({ backlinks: [], backlinkCount: 0 });
    expect((await read(as(insider), "open-note")).data.backlinks).toEqual(["secret-child"]);
    const graph = await send<MemoryGraphView>(as(member), "/v1/memories/graph");
    expect(graph.data.nodes.map(({ slug }) => slug)).toEqual(["open-note"]);
    expect(graph.data).toMatchObject({ edges: [], folders: [{ id: open.id, memoryCount: 1 }] });
    const health = await send<MemoryHealthView>(as(member), "/v1/memories/health?days=7");
    expect(health.data.total).toBe(1);
    expect(health.data.isolated.map(({ slug }) => slug)).toEqual(["open-note"]);
    const sources = await send<SourceView[]>(as(member), "/v1/sources");
    expect(sources.data[0]?.context.memories).toEqual(["open-note"]);
    await send(as(member), "/v1/sources/bulk/context", "POST", { names: ["linear"], mode: "replace" });
    const kept = await send<SourceView[]>(as(owner), "/v1/sources");
    expect(kept.data[0]?.context.memories).toEqual(["secret-root"]);
    await send(as(member), "/v1/sources/bulk/context", "POST", { names: ["linear"], memories: ["open-note"] });
  });

  test("a visible memory that links to a hidden one shows a broken link", async () => {
    await makeMemory("points-inside", { body: "see [[secret-root]]" });
    expect((await read(as(member), "points-inside")).data.brokenLinks).toEqual(["secret-root"]);
    expect((await read(as(insider), "points-inside")).data.brokenLinks).toEqual([]);
    const health = await send<MemoryHealthView>(as(member), "/v1/memories/health?days=7");
    expect(health.data.brokenLinks).toEqual([{ from: "points-inside", to: "secret-root" }]);
    await send(as(owner), "/v1/memories/points-inside", "DELETE");
  });

  test("pinned instructions, the brief and the CLI count leave it out", async () => {
    const { organizationId } = owner;
    expect(pinnedInstructions(organizationId, 4000, member.userId).data).not.toContain("secret-root");
    expect(pinnedInstructions(organizationId, 4000, null).data).not.toContain("Vault");
    expect(pinnedInstructions(organizationId, 4000, insider.userId).data).toContain("secret-root");
    const brief = await send<ContextBriefView>(as(member), "/v1/context/brief");
    expect(brief.data.pinnedCount).toBe(0);
    const status = async (account: TestAccount) =>
      (await send<{ memories: number }>({ bearer: (await createApiKey(account)).key }, "/v1/cli/status")).data.memories;
    expect(await status(member)).toBe(1);
    expect(await status(insider)).toBe(3);
  });

  test("hidden pinned rules neither appear in nor shorten a member's brief", async () => {
    const briefOf = async (account: TestAccount) =>
      (await send<ContextBriefView>(as(account), "/v1/context/brief")).data;
    const before = await briefOf(member);
    const slugs = Array.from({ length: 40 }, (_, index) => `vault-rule-${index}`);
    for (const slug of slugs) {
      await makeMemory(slug, { folderId: vault.id, pinned: true, description: "d".repeat(300) });
    }
    const visible = await briefOf(insider);
    const after = await briefOf(member);
    for (const slug of slugs) await send(as(owner), `/v1/memories/${slug}`, "DELETE");
    expect(after).toEqual(before);
    expect(visible.markdown.length).toBeLessThanOrEqual(BRIEF_MAX_CHARS);
    expect(slugs.every((slug) => visible.markdown.includes(`(\`${slug}\`)`))).toBe(true);
  });

  test("an agent follows the role of the key's owner", async () => {
    const gateway = await connectGateway((await createApiKey(member, "agent")).key);
    const run = async (name: string, args: Record<string, unknown>) =>
      textOf(await gateway.callTool({ name, arguments: args }));
    const texts = [
      await run("search_context", { query: "zircon" }),
      await run("list_memories", {}),
      await run("list_folders", {}),
      await run("list_memories", { folder: "Vault" }),
      await run("read_memory", { slugs: ["open-note", "secret-child"] }),
      await run("write_memory", { slug: "agent-note", body: "x", folder: "Payroll" }),
    ].join("\n");
    expect(gateway.getInstructions() ?? "").not.toContain("secret-root");
    await gateway.close();
    expect(texts).toContain("open-note");
    expect(texts).not.toContain("zircon plan [[open-note]]");
    expect(texts).not.toContain("Name secret");
    expect(texts).not.toContain(vault.id);
    expect((await read(as(owner), "agent-note")).status).toBe(404);
  });
});

describe("memory count", () => {
  test("list and detail agree per reader, with private memories, subfolders and the same ids in another team", async () => {
    const lead = await signUp("Count Lead");
    const listed = await joinTeam(lead, "Count Listed", "viewer");
    const outsider = await joinTeam(lead, "Count Outsider");
    const rival = await signUp("Count Rival");
    db.query("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, 'member', ?)").run(
      crypto.randomUUID(),
      rival.organizationId,
      outsider.userId,
      new Date().toISOString(),
    );
    const tree = [
      { id: "vault", parentId: null, shared: 1 },
      { id: "vault-child", parentId: "vault", shared: 2 },
      { id: "open", parentId: null, shared: 3 },
      { id: "open-child", parentId: "open", shared: 4 },
    ];
    const seed = (organizationId: string, vaultRoles: string | null, extra: number, owners: string[]) => {
      for (const { id, parentId, shared } of tree) {
        db.query(
          "INSERT INTO memory_folders (organization_id, id, name, color, parent_id, role_ids) VALUES (?, ?, ?, 'red', ?, ?)",
        ).run(organizationId, id, id, parentId, id === "vault" ? vaultRoles : null);
        for (const [index, ownerId] of [...Array<null>(shared + extra).fill(null), ...owners].entries())
          db.query(
            `INSERT INTO memories (organization_id, slug, name, type, body, folder_id, owner_user_id)
             VALUES (?, ?, 'Count', 'project', '', ?, ?)`,
          ).run(organizationId, `${id}-${index}`, id, ownerId);
      }
    };
    seed(lead.organizationId, '["viewer"]', 0, [lead.userId, outsider.userId, outsider.userId]);
    seed(rival.organizationId, null, 10, [outsider.userId]);

    const counts = (organizationId: string, viewerId: string | null) => {
      const list = listFolders(organizationId, viewerId).data ?? [];
      const listCounts = tree.map(({ id }) => list.find((folder) => folder.id === id)?.memoryCount ?? null);
      const detailCounts = tree.map(({ id }) => findFolderView(organizationId, id, viewerId).data?.memoryCount ?? null);
      expect(detailCounts).toEqual(listCounts);
      return listCounts;
    };
    expect(counts(lead.organizationId, lead.userId)).toEqual([2, 3, 4, 5]);
    expect(counts(lead.organizationId, listed.userId)).toEqual([1, 2, 3, 4]);
    expect(counts(lead.organizationId, outsider.userId)).toEqual([null, null, 5, 6]);
    expect(counts(lead.organizationId, null)).toEqual([null, null, 3, 4]);
    expect(counts(lead.organizationId, rival.userId)).toEqual([null, null, 3, 4]);
    expect(counts(rival.organizationId, outsider.userId)).toEqual([12, 13, 14, 15]);
    expect(counts(rival.organizationId, rival.userId)).toEqual([11, 12, 13, 14]);
  });
});

describe("writes", () => {
  test("a hidden slug is never changed nor revealed", async () => {
    const before = (await read(as(owner), "secret-root")).data;
    expect((await send(as(member), "/v1/memories/secret-root", "PATCH", { body: "taken" })).status).toBe(404);
    const created = await send(as(member), "/v1/memories", "POST", {
      slug: "secret-root",
      name: "Mine",
      type: "project",
      body: "taken",
    });
    expect(created.error?.code).toBe("ALREADY_EXISTS");
    expect(JSON.stringify(created)).not.toContain("zircon");
    const imported = await send<ImportResultView>(as(member), "/v1/memories/import", "POST", {
      memories: [{ slug: "secret-root", name: "Mine", type: "project", body: "taken" }],
    });
    expect(imported.data).toMatchObject({ written: 0, skipped: ["secret-root"] });
    const slugs = ["secret-root", "secret-child"];
    const moved = await send(as(member), "/v1/memories/bulk/folder", "POST", { slugs, folderId: open.id });
    expect(moved.data).toEqual({ updated: 0 });
    const hidden = await send(as(member), "/v1/memories/bulk/visibility", "PATCH", { slugs, visibility: "private" });
    expect(hidden.data).toEqual({ updated: 0 });
    expect((await read(as(owner), "secret-root")).data).toEqual(before);
  });

  test("a role that can delete does not delete what it cannot see", async () => {
    const { data: role } = await createRole(owner, "Cleaner", ["memories.write", "memories.delete"]);
    const cleaner = await joinTeam(owner, "Folder Cleaner", role.id);
    expect((await send(as(cleaner), "/v1/memories/secret-root", "DELETE")).status).toBe(404);
    const removed = await send(as(cleaner), "/v1/memories/bulk/delete", "POST", { slugs: ["secret-child"] });
    expect(removed.data).toEqual({ deleted: 0 });
    expect((await read(as(owner), "secret-child")).status).toBe(200);
  });

  test("creating, moving and nesting into a hidden folder answer not found", async () => {
    const fields = { slug: "sneak", name: "Sneak", type: "project", body: "x", folderId: vaultChild.id };
    const refusals = [
      await send(as(member), "/v1/memories", "POST", fields),
      await send(as(member), "/v1/memories/open-note", "PATCH", { folderId: vault.id }),
      await send(as(member), "/v1/memories/bulk/folder", "POST", { slugs: ["open-note"], folderId: vault.id }),
      await send(as(member), "/v1/memory-folders", "POST", { name: "Sub", color: "red", parentId: vault.id }),
      await send(as(member), `/v1/memory-folders/${open.id}`, "PATCH", { parentId: vault.id }),
      await send(as(member), `/v1/memory-folders/${vault.id}`, "PATCH", { name: "Mine" }),
      await send(as(member), `/v1/memory-folders/${vaultChild.id}`, "DELETE"),
    ];
    for (const { error } of refusals) expect(error?.code).toBe("MEMORY_FOLDER_NOT_FOUND");
    expect((await read(as(owner), "open-note")).data.folderId).toBe(open.id);
  });

  test("an import files new items only into folders the importer sees", async () => {
    const importInto = (auth: Auth, slug: string, folderId: string, visibility = "private") =>
      send<ImportResultView>(auth, "/v1/memories/import", "POST", {
        memories: [{ slug, name: slug, type: "project", body: "x", folderId, visibility }],
      });
    for (const folderId of [vault.id, vaultChild.id]) {
      for (const visibility of ["private", "shared"]) {
        const refused = await importInto(as(member), "import-sneak", folderId, visibility);
        expect(refused).toMatchObject({ status: 404, error: { code: "MEMORY_FOLDER_NOT_FOUND" } });
      }
    }
    expect((await read(as(owner), "import-sneak")).status).toBe(404);
    expect((await importInto(as(viewer), "import-viewer", open.id)).status).toBe(403);
    expect((await importInto(as(insider), "import-insider", vaultChild.id)).data.written).toBe(1);
    expect((await read(as(insider), "import-insider")).data).toMatchObject({
      folderId: vaultChild.id,
      visibility: "private",
    });
    expect((await read(as(owner), "import-insider")).status).toBe(404);
    expect((await importInto(as(admin), "import-admin", vault.id, "shared")).data.written).toBe(1);
    expect((await read(as(insider), "import-admin")).data.folderId).toBe(vault.id);
    expect((await read(as(member), "import-admin")).status).toBe(404);
    for (const slug of ["import-insider", "import-admin"]) {
      const account = slug === "import-admin" ? admin : insider;
      expect((await send(as(account), `/v1/memories/${slug}`, "DELETE")).status).toBe(200);
    }
  });

  test("a private memory stays with its owner and is not shared into a folder they cannot see", async () => {
    const shelf = await makeFolder("Shelf");
    await makeMemory("my-own", { folderId: shelf.id, visibility: "private" }, as(member));
    await restrict(as(owner), shelf.id, []);
    expect((await read(as(member), "my-own")).status).toBe(200);
    const search = await call("/v1/context/search?query=zircon&limit=20", as(member));
    const text = await search.text();
    expect(text).toContain("my-own");
    expect(text).not.toContain("Shelf");
    const shared = await send(as(member), "/v1/memories/my-own", "PATCH", { visibility: "shared" });
    expect(shared.error?.code).toBe("MEMORY_FOLDER_NOT_FOUND");
    const bulk = await send(as(member), "/v1/memories/bulk/visibility", "PATCH", {
      slugs: ["my-own"],
      visibility: "shared",
    });
    expect(bulk.data).toEqual({ updated: 0 });
    const placed = await send<MemoryView>(as(member), "/v1/memories/my-own", "PATCH", {
      visibility: "shared",
      folderId: open.id,
    });
    expect(placed.data).toMatchObject({ visibility: "shared", folderId: open.id });
    await send(as(owner), "/v1/memories/my-own", "DELETE");
  });
});

describe("moving a memory between folders with different access", () => {
  let team: MemoryFolderView;
  let everyone: MemoryFolderView;

  const patch = (auth: Auth, slug: string, json: Record<string, unknown>) =>
    send<MemoryView>(auth, `/v1/memories/${slug}`, "PATCH", json);

  const bulk = (auth: Auth, slugs: string[], folderId: string | null) =>
    send<{ updated: number }>(auth, "/v1/memories/bulk/folder", "POST", { slugs, folderId });

  const folderOf = async (slug: string) => (await read(as(owner), slug)).data.folderId;

  beforeAll(async () => {
    team = await makeFolder("Team Only");
    everyone = await makeFolder("Everyone");
    await restrict(as(owner), team.id, ["member", insiderRole]);
    await makeMemory("shift-open", { folderId: everyone.id, pinned: true });
    await makeMemory("shift-loose");
    await makeMemory("shift-closed", { folderId: team.id });
  });

  afterAll(async () => {
    await restrict(as(owner), team.id, null);
  });

  test("hiding a memory from a role requires deleting memories", async () => {
    const refusals = [
      await patch(as(member), "shift-open", { folderId: team.id }),
      await patch(as(member), "shift-open", { folderId: team.id, visibility: "shared" }),
      await bulk(as(member), ["shift-loose", "shift-open"], team.id),
    ];
    for (const { status, error } of refusals) {
      expect(status).toBe(403);
      expect(error?.message).toBe(MEMORY_MOVE_HIDES_MESSAGE);
    }
    expect(await folderOf("shift-open")).toBe(everyone.id);
    expect((await patch(as(insider), "shift-open", { folderId: team.id })).status).toBe(200);
    await bulk(as(owner), ["shift-open"], everyone.id);
  });

  test("showing a memory to more roles requires managing roles, from the panel", async () => {
    const ownerKey = { bearer: (await createApiKey(owner, "opener")).key };
    for (const auth of [as(member), as(insider), ownerKey]) {
      const single = await patch(auth, "shift-closed", { folderId: null });
      expect(single.error?.message).toBe(MEMORY_MOVE_OPENS_MESSAGE);
      const many = await bulk(auth, ["shift-loose", "shift-closed"], null);
      expect(many.error?.message).toBe(MEMORY_MOVE_OPENS_MESSAGE);
    }
    expect(await folderOf("shift-closed")).toBe(team.id);
    expect((await patch(as(admin), "shift-closed", { folderId: null })).status).toBe(200);
    await bulk(as(owner), ["shift-closed"], team.id);
  });

  test("a bulk move with one refused memory moves none", async () => {
    await makeMemory("shift-free", { folderId: open.id });
    const refused = await bulk(as(member), ["shift-free", "shift-closed"], everyone.id);
    expect(refused.status).toBe(403);
    expect(await folderOf("shift-free")).toBe(open.id);
    expect(await folderOf("shift-closed")).toBe(team.id);
    await send(as(owner), "/v1/memories/shift-free", "DELETE");
  });

  test("swapping one role for another requires both", async () => {
    const other = await makeFolder("Viewers Only");
    await restrict(as(owner), other.id, ["viewer", insiderRole]);
    const swapped = await patch(as(insider), "shift-closed", { folderId: other.id });
    expect(swapped.error?.message).toBe(MEMORY_MOVE_OPENS_MESSAGE);
    expect((await patch(as(admin), "shift-closed", { folderId: other.id })).status).toBe(200);
    await bulk(as(owner), ["shift-closed"], team.id);
  });

  test("the agent tools follow the same rule", async () => {
    const gateway = await connectGateway((await createApiKey(owner, "agent mover")).key);
    const run = async (name: string, args: Record<string, unknown>) =>
      textOf(await gateway.callTool({ name, arguments: args }));
    const texts = [
      await run("write_memory", { slug: "shift-closed", body: "changed", folderId: null }),
      await run("update_memory", { slug: "shift-closed", folder: "Everyone" }),
      await run("update_memory", { slugs: ["shift-loose", "shift-closed"], folder: "Everyone" }),
      await run("import_memory", { items: [{ slug: "shift-closed", body: "changed", folder: "Everyone" }] }),
    ];
    await gateway.close();
    for (const text of texts) expect(text).toContain(MEMORY_MOVE_OPENS_MESSAGE);
    expect((await read(as(owner), "shift-closed")).data).toMatchObject({ folderId: team.id, body: "zircon plan" });
    expect(await folderOf("shift-loose")).toBeNull();
  });

  test("private memories, new memories and moves with the same access stay free", async () => {
    const twin = await makeFolder("Team Twin");
    await restrict(as(owner), twin.id, [insiderRole, "member"]);
    expect((await patch(as(member), "shift-closed", { folderId: twin.id })).status).toBe(200);
    expect((await patch(as(member), "shift-open", { folderId: null })).status).toBe(200);
    await makeMemory("shift-new", { folderId: team.id }, as(member));
    await makeMemory("shift-own", { folderId: team.id, visibility: "private" }, as(member));
    expect((await patch(as(member), "shift-own", { folderId: null })).status).toBe(200);
    for (const slug of ["shift-open", "shift-loose", "shift-closed", "shift-new"])
      expect((await send(as(owner), `/v1/memories/${slug}`, "DELETE")).status).toBe(200);
    await restrict(as(owner), twin.id, null);
  });
});

describe("activity", () => {
  const usageOf = async (account: TestAccount) =>
    (await send<Page<ActivityUsageView>>(as(account), "/v1/activity/usage?days=7&groupBy=member")).data.items.reduce(
      (total, { calls }) => total + calls,
      0,
    );

  test("names stay hidden after the memory is deleted or moved", async () => {
    const room = await makeFolder("Room");
    await makeMemory("gone-secret", { folderId: room.id });
    await makeMemory("moved-secret", { folderId: room.id });
    await restrict(as(owner), room.id, [insiderRole]);
    const before = await usageOf(member);
    track("gone-secret", member);
    track("moved-secret", member);
    expect(await usageOf(member)).toBe(before);
    await send(as(owner), "/v1/memories/gone-secret", "DELETE");
    await send(as(owner), "/v1/memories/bulk/folder", "POST", { slugs: ["moved-secret"], folderId: null });
    const calls = await (await call("/v1/activity/calls?limit=100", as(member))).text();
    expect(calls).toContain("open-note");
    expect(calls).not.toContain("gone-secret");
    expect(calls).not.toContain("moved-secret");
    expect(await usageOf(member)).toBe(before);
    expect(await (await call("/v1/activity/calls?limit=100", as(insider))).text()).toContain("gone-secret");
    await send(as(owner), "/v1/memories/moved-secret", "DELETE");
  });

  test("calls recorded before the restriction are covered when the memory is deleted", async () => {
    const attic = await makeFolder("Attic");
    await makeMemory("old-secret", { folderId: attic.id });
    track("old-secret");
    db.query("UPDATE tool_calls SET folder_id = NULL WHERE organization_id = ? AND tool = 'old-secret'").run(
      owner.organizationId,
    );
    await restrict(as(owner), attic.id, []);
    await send(as(owner), "/v1/memories/bulk/delete", "POST", { slugs: ["old-secret"] });
    expect(await (await call("/v1/activity/calls?limit=100", as(viewer))).text()).not.toContain("old-secret");
    expect(await (await call("/v1/activity/calls?limit=100", as(admin))).text()).toContain("old-secret");
  });

  test("the history of someone else's key hides the slugs", async () => {
    const { data: role } = await createRole(owner, "Key Keeper", ["apiKeys.manage"]);
    const keeper = await joinTeam(owner, "Folder Keeper", role.id);
    const created = await createApiKey(insider, "insider agent");
    await read({ bearer: created.key }, "secret-root");
    await read({ bearer: created.key }, "open-note");
    const history = async (account: TestAccount) =>
      (await send<Page<AuditEventView>>(as(account), `/v1/api-keys/${created.id}/activity`)).data.items.map(
        ({ action }) => action,
      );
    expect((await history(keeper)).sort()).toEqual(["GET /v1/memories/open-note", "GET /v1/memories/…"]);
    expect(await history(insider)).toContain("GET /v1/memories/secret-root");
  });
});

describe("changing the access", () => {
  test("only the panel session of who manages roles changes it", async () => {
    const key = (await createApiKey(owner, "agent")).key;
    expect((await restrict({ bearer: key }, vault.id, null)).status).toBe(403);
    expect((await restrict(as(insider), vault.id, null)).status).toBe(403);
    expect((await restrict(as(member), open.id, ["member"])).status).toBe(403);
  });

  test("refuses subfolders, fixed roles and unknown roles", async () => {
    expect((await restrict(as(owner), vaultChild.id, [])).error?.message).toBe(FOLDER_ACCESS_ROOT_MESSAGE);
    for (const role of ["owner", "admin", "role_missing"])
      expect((await restrict(as(owner), open.id, [role])).error?.message).toBe(FOLDER_ACCESS_ROLES_MESSAGE);
    expect((await restrict(as(owner), "missing", null)).error?.code).toBe("MEMORY_FOLDER_NOT_FOUND");
  });

  test("refuses a role of another organization and a missing one next to valid ones", async () => {
    const stranger = await signUp("Folder Stranger");
    const { data: foreign } = await createRole(stranger, "Foreign", ["folders.manage"]);
    for (const roleIds of [[foreign.id], [insiderRole, foreign.id], ["member", insiderRole, "role_missing"]]) {
      const refused = await restrict(as(owner), open.id, roleIds);
      expect(refused.error).toMatchObject({ code: "INVALID_INPUT", message: FOLDER_ACCESS_ROLES_MESSAGE });
    }
  });

  test("looks up only custom roles and reports a storage failure", async () => {
    const folder = await makeFolder("Lookup");
    const isRoleLookup = (sql: string) => /FROM organization_roles\s+WHERE/.test(sql);
    const choose = (roleIds: string[]) =>
      withQueryFaultAsync(isRoleLookup, () => restrict(as(owner), folder.id, roleIds));
    expect((await choose(["member", "viewer"])).data.roleIds).toEqual(["member", "viewer"]);
    expect((await choose([])).data.roleIds).toEqual([]);
    expect((await choose(["admin", insiderRole])).error?.code).toBe("INVALID_INPUT");
    expect((await choose([insiderRole])).error?.code).toBe("STORAGE_FAILED");
    const repeated = await restrict(as(owner), folder.id, [insiderRole, insiderRole, "member"]);
    expect(repeated.data.roleIds).toEqual([insiderRole, "member"]);
    await restrict(as(owner), folder.id, null);
  });

  test("member and viewer can be chosen", async () => {
    const shared = await makeFolder("Readers");
    expect((await restrict(as(admin), shared.id, ["viewer", "viewer"])).data.roleIds).toEqual(["viewer"]);
    const listed = async (account: TestAccount) =>
      (await send<MemoryFolderView[]>(as(account), "/v1/memory-folders")).data.some(({ id }) => id === shared.id);
    expect(await listed(viewer)).toBe(true);
    expect(await listed(member)).toBe(false);
    await restrict(as(admin), shared.id, ["member"]);
    expect(await listed(viewer)).toBe(false);
    expect(await listed(member)).toBe(true);
    await restrict(as(admin), shared.id, null);
  });

  test("a role manager keeps their own role and does not reach a folder they cannot see", async () => {
    const { data: role } = await createRole(owner, "Role Manager", ["roles.manage", "folders.manage"]);
    const manager = await joinTeam(owner, "Folder Manager", role.id);
    expect((await restrict(as(manager), open.id, ["member"])).error?.message).toBe(FOLDER_ACCESS_OWN_ROLE_MESSAGE);
    expect((await restrict(as(manager), open.id, [])).error?.message).toBe(FOLDER_ACCESS_OWN_ROLE_MESSAGE);
    expect((await restrict(as(manager), vault.id, [role.id])).status).toBe(404);
    expect((await restrict(as(manager), open.id, [role.id, "member"])).status).toBe(200);
    expect((await restrict(as(manager), open.id, null)).data.roleIds).toBeNull();
  });
});

describe("moving and deleting folders", () => {
  test("a restricted root is neither nested nor deleted while restricted", async () => {
    const lone = await makeFolder("Lone");
    await restrict(as(owner), lone.id, [insiderRole]);
    const nested = await send(as(owner), `/v1/memory-folders/${lone.id}`, "PATCH", { parentId: open.id });
    expect(nested.error?.message).toBe(FOLDER_RESTRICTED_MOVE_MESSAGE);
    const removed = await send(as(owner), `/v1/memory-folders/${lone.id}`, "DELETE");
    expect(removed.error?.message).toBe(FOLDER_RESTRICTED_DELETE_MESSAGE);
    await restrict(as(owner), lone.id, null);
    expect((await send(as(owner), `/v1/memory-folders/${lone.id}`, "DELETE")).status).toBe(200);
  });

  test("deleting a subfolder leaves its memories and calls in the restricted folder", async () => {
    const drawer = await makeFolder("Drawer", vault.id);
    await makeMemory("drawer-secret", { folderId: drawer.id });
    track("drawer-secret");
    expect((await send(as(insider), `/v1/memory-folders/${drawer.id}`, "DELETE")).status).toBe(200);
    expect((await read(as(owner), "drawer-secret")).data.folderId).toBe(vault.id);
    expect((await read(as(member), "drawer-secret")).status).toBe(404);
    await send(as(owner), "/v1/memories/drawer-secret", "DELETE");
    expect(await (await call("/v1/activity/calls?limit=100", as(member))).text()).not.toContain("drawer-secret");
  });

  test("a subfolder taken to the root stays restricted, and only a role manager opens or closes it by moving", async () => {
    const inner = await makeFolder("Inner", vault.id);
    const loose = await makeFolder("Loose");
    await makeMemory("inner-secret", { folderId: inner.id });
    const path = `/v1/memory-folders/${inner.id}`;
    const out = await send(as(insider), path, "PATCH", { parentId: open.id });
    expect(out.error?.message).toBe(FOLDER_MOVE_OUT_FORBIDDEN_MESSAGE);
    const into = await send(as(insider), `/v1/memory-folders/${loose.id}`, "PATCH", { parentId: vault.id });
    expect(into.error?.message).toBe(FOLDER_MOVE_IN_FORBIDDEN_MESSAGE);
    const key = (await createApiKey(owner, "mover")).key;
    expect((await send({ bearer: key }, path, "PATCH", { parentId: open.id })).status).toBe(403);
    const root = await send<MemoryFolderView>(as(insider), path, "PATCH", { parentId: null });
    expect(root.data).toMatchObject({ parentId: null, roleIds: [insiderRole] });
    expect((await read(as(member), "inner-secret")).status).toBe(404);
    const placed = await send<MemoryFolderView>(as(owner), `/v1/memory-folders/${loose.id}`, "PATCH", {
      parentId: inner.id,
    });
    expect(placed.data.roleIds).toEqual([insiderRole]);
    const freed = await send<MemoryFolderView>(as(owner), `/v1/memory-folders/${loose.id}`, "PATCH", {
      parentId: open.id,
    });
    expect(freed.data.roleIds).toBeNull();
  });
});

describe("roles", () => {
  test("nobody hands out, edits or deletes a role that sees more folders than they do", async () => {
    const { data: limited } = await createRole(owner, "Limited", [
      "members.invite",
      "members.manage",
      "roles.manage",
      ...BUILT_IN_ROLE_PERMISSIONS.member,
    ]);
    const { data: seesMore } = await createRole(owner, "Sees More", ["memories.write"]);
    const { data: plain } = await createRole(owner, "Plain", []);
    const lead = await joinTeam(owner, "Folder Lead", limited.id);
    const target = await joinTeam(owner, "Folder Target", plain.id);
    const holder = await joinTeam(owner, "Folder Holder", seesMore.id);
    const room = await makeFolder("Board");
    await restrict(as(owner), room.id, [seesMore.id]);
    const rolePath = `/v1/organizations/roles/${seesMore.id}`;
    const answers = [
      (await invite(lead, seesMore.id)).error,
      (await body(await changeRole(lead, await memberIdOf(owner, target), seesMore.id))).error,
      (await body(await changeRole(lead, await memberIdOf(owner, holder), plain.id))).error,
      (await send(as(lead), rolePath, "PATCH", { name: "Taken" })).error,
      (await send(as(lead), rolePath, "DELETE")).error,
    ];
    for (const error of answers) expect(error?.message).toBe(ROLE_FOLDER_ESCALATION_MESSAGE);
    expect((await invite(lead, plain.id)).error).toBeNull();
    await restrict(as(owner), room.id, [seesMore.id, limited.id]);
    expect((await invite(lead, seesMore.id)).error).toBeNull();
  });

  test("deleting a role that falls back to Member needs the folders Member sees", async () => {
    const { data: limited } = await createRole(owner, "Role Editor", [
      "roles.manage",
      "connections.create",
      "connections.edit",
      "connections.context",
      "connections.write",
      "memories.write",
      "folders.manage",
      "skills.write",
    ]);
    const editor = await joinTeam(owner, "Folder Editor", limited.id);
    const { data: held } = await createRole(owner, "Held", []);
    await joinTeam(owner, "Folder Held", held.id);
    const room = await makeFolder("Members Only");
    await restrict(as(owner), room.id, ["member"]);
    const path = `/v1/organizations/roles/${held.id}`;
    expect((await send(as(editor), path, "DELETE")).error?.message).toBe(ROLE_FOLDER_ESCALATION_MESSAGE);
    await restrict(as(owner), room.id, null);
    expect((await send(as(editor), path, "DELETE")).status).toBe(200);
  });

  test("deleting the last listed role leaves the folder closed, never open", async () => {
    const { data: temporary } = await createRole(owner, "Temporary", []);
    const holder = await joinTeam(owner, "Folder Temporary", temporary.id);
    const room = await makeFolder("Closing");
    await makeMemory("closing-secret", { folderId: room.id });
    await restrict(as(owner), room.id, [temporary.id]);
    expect((await read(as(holder), "closing-secret")).status).toBe(200);
    expect((await send(as(owner), `/v1/organizations/roles/${temporary.id}`, "DELETE")).status).toBe(200);
    const folders = await send<MemoryFolderView[]>(as(admin), "/v1/memory-folders");
    expect(folders.data.find(({ id }) => id === room.id)?.roleIds).toEqual([]);
    for (const account of [holder, member, viewer])
      expect((await read(as(account), "closing-secret")).status).toBe(404);
    expect((await read(as(admin), "closing-secret")).status).toBe(200);
  });
});
