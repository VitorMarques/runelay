import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import type { BulkUpdateView, MemoryFolderView, SourcesSummaryView, SourceView } from "@runelay/shared";
import { db } from "@/db/connection";
import { withQueryFaultAsync } from "../../../../test/db-fault-helpers";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { type FakeMcpServer, startFakeMcp, withEnv } from "../../../../test/sources-helpers";
import { joinTeam } from "../../../../test/team-helpers";

type Auth = { cookie: string } | { bearer: string };

let owner: TestAccount;
let teammate: TestAccount;
let ownerKey: string;
let teammateKey: string;
let legacyKey: string;
let upstream: FakeMcpServer;
const restores: (() => void)[] = [];

const as = (account: TestAccount): Auth => ({ cookie: account.cookie });

const createSource = (auth: Auth, name: string, extra: Record<string, unknown> = {}) =>
  call("/v1/sources", {
    method: "POST",
    ...auth,
    json: { name, config: { kind: "mcp", url: upstream.mcpUrl }, ...extra },
  });

const sourceNames = async (auth: Auth) =>
  (await body<SourceView[]>(await call("/v1/sources", auth))).data.map((source) => source.name);

const getSource = (auth: Auth, name: string) => call(`/v1/sources/${name}`, auth);

const contextOf = async (auth: Auth, name: string) =>
  (await body<SourceView>(await getSource(auth, name))).data.context;

const bulkVisibility = (auth: Auth, names: string[], visibility: "shared" | "private") =>
  call("/v1/sources/bulk/visibility", { method: "PATCH", ...auth, json: { names, visibility } });

const bulkContext = (auth: Auth, json: Record<string, unknown>) =>
  call("/v1/sources/bulk/context", { method: "POST", ...auth, json });

const createMemory = (account: TestAccount, slug: string, visibility?: "private") =>
  call("/v1/memories", {
    method: "POST",
    cookie: account.cookie,
    json: { slug, name: slug, type: "project", body: `body of ${slug}`, ...(visibility ? { visibility } : {}) },
  });

const createSkill = (account: TestAccount, slug: string) =>
  call("/v1/skills", { method: "POST", cookie: account.cookie, json: { slug, name: slug, body: `skill ${slug}` } });

const linkCount = (column: "source_name" | "slug", value: string) =>
  db
    .query<{ total: number }, [string, string]>(
      `SELECT COUNT(*) AS total FROM source_context WHERE organization_id = ? AND ${column} = ?`,
    )
    .get(owner.organizationId, value)?.total;

beforeAll(async () => {
  restores.push(withEnv("RUNELAY_ALLOW_PRIVATE_URLS", true));
  upstream = startFakeMcp();
  owner = await signUp("Visibility Owner");
  teammate = await joinTeam(owner, "Visibility Teammate");
  ownerKey = (await createApiKey(owner, "owner")).key;
  teammateKey = (await createApiKey(teammate, "teammate")).key;
  const legacy = await createApiKey(owner, "legacy");
  db.query("DELETE FROM api_key_owners WHERE key_id = ?").run(legacy.id);
  legacyKey = legacy.key;
  expect((await createSource(as(owner), "team_docs")).status).toBe(201);
  const secret = await createSource(as(owner), "secret_docs", { visibility: "private" });
  expect(secret.status).toBe(201);
});

afterEach(() => {
  for (const restore of restores.splice(1).reverse()) restore();
});

afterAll(() => {
  for (const restore of restores.reverse()) restore();
  upstream.stop();
});

describe("private sources", () => {
  test("the owner sees a private source as private", async () => {
    const { data } = await body<SourceView>(await getSource(as(owner), "secret_docs"));
    expect(data).toMatchObject({ name: "secret_docs", visibility: "private", ownerId: owner.userId, status: "ok" });
    expect((await body<SourceView>(await getSource(as(owner), "team_docs"))).data).toMatchObject({
      visibility: "shared",
      ownerId: null,
    });
  });

  test("another member and their key never see it", async () => {
    expect(await sourceNames(as(owner))).toEqual(expect.arrayContaining(["team_docs", "secret_docs"]));
    expect(await sourceNames({ bearer: ownerKey })).toEqual(expect.arrayContaining(["team_docs", "secret_docs"]));
    for (const auth of [as(teammate), { bearer: teammateKey }]) {
      const names = await sourceNames(auth);
      expect(names).toContain("team_docs");
      expect(names).not.toContain("secret_docs");
      const read = await getSource(auth, "secret_docs");
      expect(read.status).toBe(404);
      expect((await body(read)).error?.code).toBe("SOURCE_NOT_FOUND");
    }
    const owned = await body<SourcesSummaryView>(await call("/v1/sources/summary", as(owner)));
    const other = await body<SourcesSummaryView>(await call("/v1/sources/summary", as(teammate)));
    expect(owned.data.total - other.data.total).toBe(1);
  });

  test("another member cannot touch it nor reuse its name", async () => {
    const auth = as(teammate);
    const attempts = [
      call("/v1/sources/secret_docs", { method: "PATCH", ...auth, json: { enabled: false } }),
      call("/v1/sources/secret_docs/test", { method: "POST", ...auth }),
      call("/v1/sources/secret_docs/oauth", { method: "POST", ...auth }),
    ];
    for (const response of await Promise.all(attempts)) {
      expect(response.status).toBe(404);
      expect((await body(response)).error?.code).toBe("SOURCE_NOT_FOUND");
    }
    const removal = await call("/v1/sources/secret_docs", { method: "DELETE", ...auth });
    expect(removal.status).toBe(403);
    const taken = await createSource(auth, "secret_docs");
    expect(taken.status).toBe(409);
    expect((await body(taken)).error?.code).toBe("ALREADY_EXISTS");
    expect((await body<SourceView>(await getSource(as(owner), "secret_docs"))).data.enabled).toBe(true);
  });

  test("a legacy key without owner sees only shared and cannot write", async () => {
    const names = await sourceNames({ bearer: legacyKey });
    expect(names).toContain("team_docs");
    expect(names).not.toContain("secret_docs");
    const refused = await createSource({ bearer: legacyKey }, "legacy_private", { visibility: "private" });
    expect(refused.status).toBe(403);
    expect((await body(refused)).error?.code).toBe("FORBIDDEN");
    const shared = await createSource({ bearer: legacyKey }, "legacy_shared", { visibility: "shared" });
    expect(shared.status).toBe(403);
    expect((await body(shared)).error?.code).toBe("FORBIDDEN");
    expect(await sourceNames(as(owner))).not.toContain("legacy_shared");
  });

  test("updating the visibility moves a source in and out of sight", async () => {
    expect((await createSource(as(owner), "toggle_docs")).status).toBe(201);
    const hidden = await call("/v1/sources/toggle_docs", {
      method: "PATCH",
      ...as(owner),
      json: { visibility: "private" },
    });
    expect(hidden.status).toBe(200);
    expect((await body<SourceView>(hidden)).data).toMatchObject({ visibility: "private", ownerId: owner.userId });
    expect(await sourceNames(as(teammate))).not.toContain("toggle_docs");
    const shown = await call("/v1/sources/toggle_docs", {
      method: "PATCH",
      ...as(owner),
      json: { visibility: "shared" },
    });
    expect((await body<SourceView>(shown)).data).toMatchObject({ visibility: "shared", ownerId: null });
    expect(await sourceNames(as(teammate))).toContain("toggle_docs");
  });

  test("a storage failure while setting the owner is reported", async () => {
    const created = await withQueryFaultAsync(
      (sql) => sql.startsWith("UPDATE sources SET owner_user_id = ? WHERE"),
      () => createSource(as(owner), "owner_fault", { visibility: "private" }),
    );
    expect((await body(created)).error?.code).toBe("STORAGE_FAILED");
    expect((await createSource(as(owner), "owner_fault_patch")).status).toBe(201);
    const patched = await withQueryFaultAsync(
      (sql) => sql.startsWith("UPDATE sources SET owner_user_id = ? WHERE"),
      () => call("/v1/sources/owner_fault_patch", { method: "PATCH", ...as(owner), json: { visibility: "private" } }),
    );
    expect((await body(patched)).error?.code).toBe("STORAGE_FAILED");
  });
});

describe("bulk visibility", () => {
  test("makes several sources private at once", async () => {
    for (const name of ["bulk_a", "bulk_b"]) expect((await createSource(as(owner), name)).status).toBe(201);
    const response = await bulkVisibility(as(owner), ["bulk_a", "bulk_b", "missing"], "private");
    expect(response.status).toBe(200);
    expect((await body<BulkUpdateView>(response)).data).toEqual({ updated: 2 });
    const names = await sourceNames(as(teammate));
    expect(names).not.toContain("bulk_a");
    expect(names).not.toContain("bulk_b");
    for (const name of ["bulk_a", "bulk_b"]) {
      expect((await body<SourceView>(await getSource(as(owner), name))).data.ownerId).toBe(owner.userId);
    }
  });

  test("never touches a source the caller cannot see", async () => {
    const response = await bulkVisibility({ bearer: teammateKey }, ["bulk_a", "secret_docs"], "shared");
    expect((await body<BulkUpdateView>(response)).data).toEqual({ updated: 0 });
    expect((await body<SourceView>(await getSource(as(owner), "bulk_a"))).data.visibility).toBe("private");
  });

  test("shares again and refuses any change without an owner", async () => {
    const shared = await bulkVisibility(as(owner), ["bulk_a", "bulk_b"], "shared");
    expect((await body<BulkUpdateView>(shared)).data).toEqual({ updated: 2 });
    expect(await sourceNames(as(teammate))).toEqual(expect.arrayContaining(["bulk_a", "bulk_b"]));
    const refused = await bulkVisibility({ bearer: legacyKey }, ["bulk_a"], "private");
    expect(refused.status).toBe(403);
    expect((await body(refused)).error?.code).toBe("FORBIDDEN");
    const legacyShared = await bulkVisibility({ bearer: legacyKey }, ["bulk_a"], "shared");
    expect(legacyShared.status).toBe(403);
    expect((await body(legacyShared)).error?.code).toBe("FORBIDDEN");
  });

  test("rejects an empty list", async () => {
    expect((await bulkVisibility(as(owner), [], "private")).status).toBe(400);
  });

  test("storage failures are reported", async () => {
    const visibility = await withQueryFaultAsync(
      (sql) => sql.startsWith("UPDATE sources SET owner_user_id = ?, updated_at"),
      () => bulkVisibility(as(owner), ["bulk_a"], "shared"),
    );
    expect((await body(visibility)).error?.code).toBe("STORAGE_FAILED");
    const context = await withQueryFaultAsync(
      (sql) => sql.includes("json_each") && sql.includes("FROM sources t"),
      () => bulkContext(as(owner), { names: ["bulk_a"] }),
    );
    expect((await body(context)).error?.code).toBe("STORAGE_FAILED");
  });
});

describe("bulk context", () => {
  beforeAll(async () => {
    for (const name of ["ctx_a", "ctx_b"]) expect((await createSource(as(owner), name)).status).toBe(201);
    for (const slug of ["alpha", "beta"]) expect((await createMemory(owner, slug)).status).toBe(201);
    expect((await createSkill(owner, "deploy")).status).toBe(201);
    expect((await createMemory(teammate, "teammate-notes", "private")).status).toBe(201);
  });

  test("adds memories and skills to several sources", async () => {
    const response = await bulkContext(as(owner), {
      names: ["ctx_a", "ctx_b", "missing"],
      memories: ["alpha", "ghost"],
      skills: ["deploy"],
    });
    expect(response.status).toBe(200);
    expect((await body<BulkUpdateView>(response)).data).toEqual({ updated: 2 });
    for (const name of ["ctx_a", "ctx_b"]) {
      expect(await contextOf(as(owner), name)).toEqual({ memories: ["alpha"], skills: ["deploy"] });
    }
    const again = await bulkContext(as(owner), { names: ["ctx_a"], memories: ["alpha"], mode: "add" });
    expect((await body<BulkUpdateView>(again)).data).toEqual({ updated: 1 });
    expect(linkCount("source_name", "ctx_a")).toBe(2);
  });

  test("replace swaps the links of the chosen sources only", async () => {
    await bulkContext(as(owner), { names: ["ctx_a"], memories: ["beta"], mode: "replace" });
    expect(await contextOf(as(owner), "ctx_a")).toEqual({ memories: ["beta"], skills: [] });
    expect(await contextOf(as(owner), "ctx_b")).toEqual({ memories: ["alpha"], skills: ["deploy"] });
  });

  test("remove drops only the given links", async () => {
    await bulkContext(as(owner), { names: ["ctx_b"], memories: ["alpha"], mode: "remove" });
    expect(await contextOf(as(owner), "ctx_b")).toEqual({ memories: [], skills: ["deploy"] });
  });

  test("a private memory link stays hidden from others and survives their replace", async () => {
    const linked = await bulkContext(as(teammate), { names: ["ctx_a"], memories: ["teammate-notes"] });
    expect((await body<BulkUpdateView>(linked)).data).toEqual({ updated: 1 });
    expect(await contextOf(as(teammate), "ctx_a")).toEqual({ memories: ["beta", "teammate-notes"], skills: [] });
    expect(await contextOf(as(owner), "ctx_a")).toEqual({ memories: ["beta"], skills: [] });
    await bulkContext(as(owner), { names: ["ctx_a"], memories: ["alpha"], mode: "replace" });
    expect(await contextOf(as(owner), "ctx_a")).toEqual({ memories: ["alpha"], skills: [] });
    expect(await contextOf(as(teammate), "ctx_a")).toEqual({ memories: ["alpha", "teammate-notes"], skills: [] });
  });

  test("cannot link what the caller cannot see", async () => {
    const foreign = await bulkContext(as(owner), { names: ["ctx_b"], memories: ["teammate-notes"] });
    expect((await body<BulkUpdateView>(foreign)).data).toEqual({ updated: 1 });
    expect(await contextOf(as(teammate), "ctx_b")).toEqual({ memories: [], skills: ["deploy"] });
    const hiddenSource = await bulkContext(as(teammate), { names: ["secret_docs"], memories: ["alpha"] });
    expect((await body<BulkUpdateView>(hiddenSource)).data).toEqual({ updated: 0 });
    expect(await contextOf(as(owner), "secret_docs")).toEqual({ memories: [], skills: [] });
  });

  test("links follow a rename and go away with the source", async () => {
    const renamed = await call("/v1/sources/ctx_a", { method: "PATCH", ...as(owner), json: { name: "ctx_renamed" } });
    expect(renamed.status).toBe(200);
    expect((await body<SourceView>(renamed)).data.context).toEqual({ memories: ["alpha"], skills: [] });
    expect(linkCount("source_name", "ctx_a")).toBe(0);
    expect(linkCount("source_name", "ctx_renamed")).toBe(2);
    expect((await call("/v1/sources/ctx_renamed", { method: "DELETE", ...as(owner) })).status).toBe(200);
    expect(linkCount("source_name", "ctx_renamed")).toBe(0);
    expect((await createSource(as(owner), "ctx_renamed")).status).toBe(201);
    expect(await contextOf(as(owner), "ctx_renamed")).toEqual({ memories: [], skills: [] });
  });

  test("deleting a memory or a skill removes its links", async () => {
    await bulkContext(as(owner), { names: ["ctx_b"], memories: ["beta"] });
    expect(await contextOf(as(owner), "ctx_b")).toEqual({ memories: ["beta"], skills: ["deploy"] });
    expect((await call("/v1/memories/beta", { method: "DELETE", ...as(owner) })).status).toBe(200);
    expect(linkCount("slug", "beta")).toBe(0);
    expect((await call("/v1/skills/deploy", { method: "DELETE", ...as(owner) })).status).toBe(200);
    expect(linkCount("slug", "deploy")).toBe(0);
    expect(await contextOf(as(owner), "ctx_b")).toEqual({ memories: [], skills: [] });
  });

  test("another member cannot delete a private memory nor its links", async () => {
    await bulkContext(as(teammate), { names: ["ctx_b"], memories: ["teammate-notes"] });
    const refused = await call("/v1/memories/teammate-notes", { method: "DELETE", ...as(owner) });
    expect(refused.status).toBe(404);
    expect(linkCount("slug", "teammate-notes")).toBe(1);
  });
});

describe("large bulk context", () => {
  const names = Array.from({ length: 10 }, (_, index) => `large_${index}`);
  const memories = Array.from({ length: 4 }, (_, index) => `large-memory-${index}`);
  const skills = ["large-skill-0", "large-skill-1"];

  const linksOf = () =>
    db
      .query<{ source: string; kind: string; slug: string }, [string]>(
        `SELECT source_name AS source, kind, slug FROM source_context
         WHERE organization_id = ? AND source_name LIKE 'large_%' ORDER BY source_name, kind, slug`,
      )
      .all(owner.organizationId);

  const expected = names.flatMap((source) => [
    ...memories.map((slug) => ({ source, kind: "memory", slug })),
    ...skills.map((slug) => ({ source, kind: "skill", slug })),
  ]);

  beforeAll(async () => {
    for (const name of names) expect((await createSource(as(owner), name)).status).toBe(201);
    expect((await createSource(as(owner), "large_secret", { visibility: "private" })).status).toBe(201);
    for (const slug of memories) expect((await createMemory(owner, slug)).status).toBe(201);
    for (const slug of skills) expect((await createSkill(owner, slug)).status).toBe(201);
    expect((await createMemory(owner, "large-private", "private")).status).toBe(201);
    expect((await createMemory(owner, "large-restricted")).status).toBe(201);
    const folder = await call("/v1/memory-folders", {
      method: "POST",
      ...as(owner),
      json: { name: "Large vault", color: "red" },
    });
    const { id: folderId } = (await body<MemoryFolderView>(folder)).data;
    const moved = await call("/v1/memories/large-restricted", { method: "PATCH", ...as(owner), json: { folderId } });
    expect(moved.status).toBe(200);
    const restricted = await call(`/v1/memory-folders/${folderId}/access`, {
      method: "PATCH",
      ...as(owner),
      json: { roleIds: ["viewer"] },
    });
    expect(restricted.status).toBe(200);
  });

  test("a failure midway leaves no partial links", async () => {
    db.run(`CREATE TEMP TRIGGER large_fault BEFORE INSERT ON main.source_context
      WHEN NEW.kind = 'skill' BEGIN SELECT RAISE(ABORT, 'disk I/O error'); END`);
    try {
      const response = await bulkContext(as(owner), { names, memories, skills });
      expect((await body(response)).error?.code).toBe("STORAGE_FAILED");
    } finally {
      db.run("DROP TRIGGER large_fault");
    }
    expect(linksOf()).toEqual([]);
  });

  test("adds only visible keys, once each, through the bulk insert", async () => {
    await bulkContext(as(owner), { names: ["large_0"], memories: ["large-memory-0"] });
    let inserts = 0;
    const input = {
      names: [...names, "large_0", "large_secret", "missing"],
      memories: [...memories, "large-memory-0", "large-private", "large-restricted", "ghost"],
      skills: [...skills, "large-skill-0", "ghost"],
    };
    const response = await withQueryFaultAsync(
      (sql) => {
        if (sql.startsWith("INSERT OR IGNORE INTO source_context") && sql.includes("json_each")) inserts += 1;
        return false;
      },
      () => bulkContext(as(teammate), input),
    );
    expect((await body<BulkUpdateView>(response)).data).toEqual({ updated: names.length });
    expect(inserts).toBe(1);
    expect(linksOf()).toEqual(expected);
    const again = await bulkContext(as(teammate), input);
    expect((await body<BulkUpdateView>(again)).data).toEqual({ updated: names.length });
    expect(linksOf()).toEqual(expected);
  });

  test("large replace and remove keep private and restricted links", async () => {
    const hiddenSlugs = ["large-private", "large-restricted"];
    await bulkContext(as(owner), { names, memories: [...memories, ...hiddenSlugs] });
    const hidden = names.flatMap((source) => hiddenSlugs.map((slug) => ({ source, kind: "memory", slug })));
    expect(linksOf()).toHaveLength(expected.length + hidden.length);
    const replaced = await bulkContext(as(teammate), { names, memories, skills, mode: "replace" });
    expect((await body<BulkUpdateView>(replaced)).data).toEqual({ updated: names.length });
    expect(linksOf()).toHaveLength(expected.length + hidden.length);
    const removed = await bulkContext(as(teammate), {
      names,
      memories: [...memories, ...hiddenSlugs],
      skills,
      mode: "remove",
    });
    expect((await body<BulkUpdateView>(removed)).data).toEqual({ updated: names.length });
    expect(linksOf()).toEqual(hidden);
  });
});
