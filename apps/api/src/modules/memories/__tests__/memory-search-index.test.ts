import { beforeEach, expect, test } from "bun:test";
import { db } from "@/db/connection";
import {
  deleteMemoryRow,
  deleteMemoryRows,
  insertMemory,
  upsertMemories,
} from "@/modules/memories/repositories/memory.repository";
import { withQueryFault } from "../../../../test/db-fault-helpers";
import { resetDatabase } from "../../../../test/helpers";

const memory = (slug: string, body: string) => ({
  slug,
  name: slug,
  description: "",
  type: "project" as const,
  body,
  pinned: false,
});

const indexed = (organizationId: string) =>
  db
    .query<{ slug: string; body: string }, [string]>(
      "SELECT slug, body FROM memories_fts WHERE organization_id = ? ORDER BY slug, body",
    )
    .all(organizationId)
    .map(({ slug, body }) => `${slug}:${body}`);

beforeEach(() => {
  resetDatabase();
  db.query("DELETE FROM memories_fts").run();
});

test("keeps one search row per memory when a slug repeats or is recreated", () => {
  upsertMemories("org-a", [memory("deploy", "first"), memory("deploy-api", "api"), memory("deploy", "second")]);
  expect(indexed("org-a")).toEqual(["deploy:second", "deploy-api:api"]);
  deleteMemoryRow("org-a", "deploy");
  insertMemory("org-a", memory("deploy", "third"));
  expect(insertMemory("org-a", memory("deploy", "refused")).error?.code).toBe("ALREADY_EXISTS");
  upsertMemories("org-a", [memory("deploy", "fourth")]);
  expect(indexed("org-a")).toEqual(["deploy:fourth", "deploy-api:api"]);
});

test("bulk delete removes only the exact slugs of the organization", () => {
  const slugs = ["cafe", "café", "deploy", "Deploy", "deploy-api", "deploy_api"];
  for (const organizationId of ["org-a", "org-b"]) {
    upsertMemories(
      organizationId,
      slugs.map((slug) => memory(slug, organizationId)),
    );
  }
  expect(deleteMemoryRows("org-a", ["cafe", "deploy", "deploy-api", "missing"]).data).toBe(3);
  expect(indexed("org-a")).toEqual(["Deploy:org-a", "café:org-a", "deploy_api:org-a"]);
  expect(indexed("org-b")).toHaveLength(slugs.length);
  expect(deleteMemoryRows("org-b", slugs).data).toBe(slugs.length);
  expect(indexed("org-b")).toEqual([]);
});

test("a failed import leaves the search rows as they were", () => {
  upsertMemories("org-a", [memory("deploy", "first")]);
  let inserts = 0;
  const failed = withQueryFault(
    (sql) => sql.startsWith("INSERT INTO memories_fts") && ++inserts === 2,
    () => upsertMemories("org-a", [memory("deploy", "second"), memory("fresh", "new")]),
  );
  expect(failed.error?.code).toBe("STORAGE_FAILED");
  expect(indexed("org-a")).toEqual(["deploy:first"]);
  upsertMemories("org-a", [memory("fresh", "new")]);
  expect(indexed("org-a")).toEqual(["deploy:first", "fresh:new"]);
});
