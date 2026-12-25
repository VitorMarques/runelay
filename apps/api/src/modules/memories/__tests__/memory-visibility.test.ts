import { beforeAll, describe, expect, test } from "bun:test";
import type { ImportResultView, MemoryFolderView, MemoryListItemView, MemoryView, Page } from "@runelay/shared";
import { db } from "@/db/connection";
import { MEMORY_PIN_FORBIDDEN_MESSAGE } from "@/modules/memories/constants/memory.constants";
import { importMemories, importMemoryItems } from "@/modules/memories/services/memory.service";
import { withQueryFault } from "../../../../test/db-fault-helpers";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { joinTeam } from "../../../../test/team-helpers";

type Auth = { cookie: string } | { bearer: string };

let owner: TestAccount;
let teammate: TestAccount;
let teammateKey: string;
let ownerKey: string;
let legacyKey: string;

const create = (auth: Auth, slug: string, extra: Record<string, unknown> = {}) =>
  call("/v1/memories", {
    method: "POST",
    ...auth,
    json: { slug, name: slug, type: "project", body: `notes about ${slug}`, ...extra },
  });

const slugs = async (auth: Auth, query = "") =>
  (await body<Page<MemoryListItemView>>(await call(`/v1/memories${query}`, auth))).data.items.map((item) => item.slug);

beforeAll(async () => {
  owner = await signUp("Memory Owner");
  teammate = await joinTeam(owner, "Memory Teammate");
  ownerKey = (await createApiKey(owner, "owner")).key;
  teammateKey = (await createApiKey(teammate, "teammate")).key;
  const legacy = await createApiKey(owner, "legacy");
  db.query("DELETE FROM api_key_owners WHERE key_id = ?").run(legacy.id);
  legacyKey = legacy.key;
  expect((await create({ cookie: owner.cookie }, "team-notes")).status).toBe(201);
  const secret = await create({ cookie: owner.cookie }, "owner-secret", { visibility: "private" });
  expect(secret.status).toBe(201);
  expect((await body<MemoryView>(secret)).data.visibility).toBe("private");
});

describe("private memories", () => {
  test("stay out of sight for another member, their key and a legacy key", async () => {
    expect(await slugs({ cookie: owner.cookie })).toEqual(expect.arrayContaining(["team-notes", "owner-secret"]));
    expect(await slugs({ bearer: ownerKey })).toContain("owner-secret");
    for (const [auth, patchStatus] of [
      [{ cookie: teammate.cookie }, 404],
      [{ bearer: teammateKey }, 404],
      [{ bearer: legacyKey }, 403],
    ] as const) {
      expect(await slugs(auth)).toEqual(["team-notes"]);
      expect((await call("/v1/memories/owner-secret", auth)).status).toBe(404);
      const patched = await call("/v1/memories/owner-secret", { method: "PATCH", ...auth, json: { body: "hijack" } });
      expect(patched.status).toBe(patchStatus);
    }
    const kept = await body<MemoryView>(await call("/v1/memories/owner-secret", { cookie: owner.cookie }));
    expect(kept.data.body).toBe("notes about owner-secret");
  });

  test("a gateway import never reads or changes another member's private memory", () => {
    const { organizationId } = owner;
    const item = { slug: "owner-secret", body: "notes about owner-secret" };
    const refused = importMemoryItems(organizationId, [item], teammate.userId);
    expect(refused.items).toEqual([
      { slug: "owner-secret", status: "failed", error: 'Já existe uma memória "owner-secret".' },
    ]);
    expect(importMemoryItems(organizationId, [item], null).items).toEqual(refused.items);
    expect(importMemoryItems(organizationId, [item], owner.userId)).toMatchObject({ skipped: 1, failed: 0 });
  });

  test("filter by visibility", async () => {
    expect(await slugs({ cookie: owner.cookie }, "?visibility=private")).toEqual(["owner-secret"]);
    expect(await slugs({ cookie: owner.cookie }, "?visibility=shared")).toEqual(["team-notes"]);
    expect(await slugs({ cookie: teammate.cookie }, "?visibility=private")).toEqual([]);
  });

  test("a legacy key cannot create private memories", async () => {
    const refused = await create({ bearer: legacyKey }, "legacy-secret", { visibility: "private" });
    expect(refused.status).toBe(403);
    expect((await body(refused)).error?.code).toBe("FORBIDDEN");
    const patched = await call("/v1/memories/team-notes", {
      method: "PATCH",
      bearer: legacyKey,
      json: { visibility: "private" },
    });
    expect(patched.status).toBe(403);
  });

  test("the owner turns a shared memory private and back", async () => {
    expect((await create({ cookie: owner.cookie }, "toggle")).status).toBe(201);
    const hidden = await call("/v1/memories/toggle", {
      method: "PATCH",
      cookie: owner.cookie,
      json: { visibility: "private" },
    });
    expect((await body<MemoryView>(hidden)).data.visibility).toBe("private");
    expect(await slugs({ cookie: teammate.cookie })).not.toContain("toggle");
    await call("/v1/memories/toggle", { method: "PATCH", cookie: owner.cookie, json: { visibility: "shared" } });
    expect(await slugs({ cookie: teammate.cookie })).toContain("toggle");
  });

  test("an import by another member skips a private memory with the same slug", async () => {
    const response = await call("/v1/memories/import", {
      method: "POST",
      cookie: teammate.cookie,
      json: { memories: [{ slug: "owner-secret", name: "Overwrite", type: "project", body: "overwritten" }] },
    });
    expect((await body<ImportResultView>(response)).data).toMatchObject({ written: 0, skipped: ["owner-secret"] });
    const kept = await body<MemoryView>(await call("/v1/memories/owner-secret", { cookie: owner.cookie }));
    expect(kept.data.body).toBe("notes about owner-secret");
    const own = await call("/v1/memories/import", {
      method: "POST",
      cookie: owner.cookie,
      json: { memories: [{ slug: "owner-secret", name: "Mine", type: "project", body: "updated by owner" }] },
    });
    expect((await body<ImportResultView>(own)).data).toMatchObject({ written: 1, skipped: [] });
  });
});

describe("private memory import", () => {
  const item = (slug: string, extra: Record<string, unknown> = {}) => ({
    slug,
    name: slug,
    type: "project",
    body: `notes about ${slug}`,
    ...extra,
  });
  const send = (auth: Auth, ...memories: Record<string, unknown>[]) =>
    call("/v1/memories/import", { method: "POST", ...auth, json: { memories } });
  const read = async (auth: Auth, slug: string) =>
    (await body<MemoryView>(await call(`/v1/memories/${slug}`, auth))).data;
  const createFolder = async (account: TestAccount, name: string) => {
    const response = await call("/v1/memory-folders", {
      method: "POST",
      cookie: account.cookie,
      json: { name, color: "blue" },
    });
    return (await body<MemoryFolderView>(response)).data.id;
  };

  test("keeps the importer as owner and the folder, and survives a second import", async () => {
    const folderId = await createFolder(owner, "Imported");
    const otherId = await createFolder(owner, "Other");
    const session = { cookie: teammate.cookie };
    const sent = item("import-private", { visibility: "private", folderId });
    expect((await body<ImportResultView>(await send({ bearer: teammateKey }, sent))).data.written).toBe(1);
    expect(await read(session, "import-private")).toMatchObject({ visibility: "private", folderId });
    for (const auth of [{ cookie: owner.cookie }, { bearer: ownerKey }, { bearer: legacyKey }]) {
      expect((await call("/v1/memories/import-private", auth)).status).toBe(404);
      expect(await slugs(auth)).not.toContain("import-private");
    }
    expect((await body<ImportResultView>(await send(session, sent))).data.unchanged).toEqual(["import-private"]);
    const changed = item("import-private", { body: "changed", visibility: "shared", folderId: otherId });
    expect((await body<ImportResultView>(await send(session, changed))).data.written).toBe(1);
    expect(await read(session, "import-private")).toMatchObject({ body: "changed", visibility: "private", folderId });
    const conflict = await send({ cookie: owner.cookie }, item("import-private", { visibility: "private" }));
    expect((await body<ImportResultView>(conflict)).data.skipped).toEqual(["import-private"]);
  });

  test("never writes private content into a shared memory, even within one request", async () => {
    const session = { cookie: owner.cookie };
    expect((await send(session, item("import-shared"))).status).toBe(200);
    const response = await send(
      session,
      item("import-shared", { body: "secret", visibility: "private" }),
      item("import-twice"),
      item("import-twice", { body: "secret", visibility: "private" }),
    );
    expect((await body<ImportResultView>(response)).data).toMatchObject({
      written: 1,
      skipped: ["import-shared", "import-twice"],
    });
    for (const slug of ["import-shared", "import-twice"]) {
      const stored = await read({ cookie: teammate.cookie }, slug);
      expect(stored).toMatchObject({ body: `notes about ${slug}`, visibility: "shared" });
    }
  });

  test("a private item without an identified owner refuses the whole import", async () => {
    const plain = { name: "x", description: "", type: "project" as const, body: "x", pinned: false };
    const memories = [
      { ...plain, slug: "ownerless-shared" },
      { ...plain, slug: "ownerless-private", visibility: "private" as const },
    ];
    expect(importMemories(owner.organizationId, { memories }).error?.code).toBe("FORBIDDEN");
    expect(await slugs({ cookie: owner.cookie })).not.toContain("ownerless-shared");
    expect(await slugs({ cookie: owner.cookie })).not.toContain("ownerless-private");
    expect((await send({ bearer: legacyKey }, item("legacy-private", { visibility: "private" }))).status).toBe(403);
  });

  test("an unknown folder or one from another organization refuses new items only", async () => {
    const outsider = await signUp("Import Outsider");
    const session = { cookie: owner.cookie };
    for (const folderId of ["missing-folder", await createFolder(outsider, "Foreign")]) {
      const refused = await send(session, item("folder-valid"), item("folder-invalid", { folderId }));
      expect(refused.status).toBe(404);
      expect((await body(refused)).error?.code).toBe("MEMORY_FOLDER_NOT_FOUND");
      expect(await slugs(session)).not.toContain("folder-valid");
      const update = await send(session, item("team-notes", { body: `updated ${folderId}`, folderId }));
      expect((await body<ImportResultView>(update)).data.written).toBe(1);
      expect((await read(session, "team-notes")).folderId).toBeNull();
    }
    const failed = withQueryFault(
      (sql) => sql.includes("json_each(?1) i"),
      () =>
        importMemories(owner.organizationId, {
          memories: [
            { slug: "fault", name: "x", description: "", type: "project", body: "x", pinned: false, folderId: "x" },
          ],
        }),
    );
    expect(failed.error?.code).toBe("STORAGE_FAILED");
  });
});

describe("pinning and private backlinks", () => {
  test("only roles with memories.pin pin memories, by create, update or import", async () => {
    const pinned = await create({ cookie: teammate.cookie }, "teammate-pin", { pinned: true });
    expect(pinned.status).toBe(403);
    expect((await body(pinned)).error?.message).toBe(MEMORY_PIN_FORBIDDEN_MESSAGE);
    expect((await create({ cookie: teammate.cookie }, "teammate-plain")).status).toBe(201);
    const patched = await call("/v1/memories/teammate-plain", {
      method: "PATCH",
      cookie: teammate.cookie,
      json: { pinned: true },
    });
    expect(patched.status).toBe(403);
    const imported = await call("/v1/memories/import", {
      method: "POST",
      bearer: teammateKey,
      json: { memories: [{ slug: "teammate-plain", name: "x", type: "project", body: "changed", pinned: true }] },
    });
    expect(imported.status).toBe(200);
    const stored = await body<MemoryView>(await call("/v1/memories/teammate-plain", { cookie: owner.cookie }));
    expect(stored.data).toMatchObject({ body: "changed", pinned: false });
    const byOwner = await call("/v1/memories/teammate-plain", {
      method: "PATCH",
      cookie: owner.cookie,
      json: { pinned: true },
    });
    expect((await body<MemoryView>(byOwner)).data.pinned).toBe(true);
    const failed = withQueryFault(
      (sql) => sql.includes("SELECT m.role, r.permissions"),
      () => importMemories(owner.organizationId, { memories: [] }, owner.userId),
    );
    expect(failed.error?.code).toBe("STORAGE_FAILED");
  });

  test("backlink counts ignore private memories the viewer cannot see", async () => {
    expect((await create({ cookie: owner.cookie }, "link-target")).status).toBe(201);
    const secret = await create({ cookie: owner.cookie }, "secret-linker", {
      visibility: "private",
      body: "see [[link-target]]",
    });
    expect(secret.status).toBe(201);
    const countFor = async (auth: { cookie: string }) =>
      (await body<MemoryView>(await call("/v1/memories/link-target", auth))).data.backlinkCount;
    expect(await countFor({ cookie: owner.cookie })).toBe(1);
    expect(await countFor({ cookie: teammate.cookie })).toBe(0);
  });
});
