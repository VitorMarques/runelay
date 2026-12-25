import { afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { importSourcesSchema } from "@runelay/shared";
import { env } from "@/config/env";
import { db } from "@/db/connection";
import {
  createMemory,
  importMemories,
  importMemoryItems,
  listMemoryVersions,
  updateMemory,
} from "@/modules/memories/services/memory.service";
import { createSkill, importSkills, updateSkill, writeSkillFile } from "@/modules/skills/services/skill.service";
import { importSources } from "@/modules/sources/services/source.service";
import { withQueryFault } from "../../../test/db-fault-helpers";
import { resetDatabase, signUp, type TestAccount } from "../../../test/helpers";

const original = { ...env };
let account: TestAccount;

beforeAll(async () => {
  resetDatabase();
  account = await signUp("Quota");
});

beforeEach(() => {
  db.run("SAVEPOINT quota_test");
  Object.assign(env, { RUNELAY_QUOTAS: true });
});

afterEach(() => {
  Object.assign(env, original);
  db.run("ROLLBACK TO quota_test");
  db.run("RELEASE quota_test");
});

const memory = (slug: string, body = "corpo") => ({
  slug,
  name: slug,
  description: "",
  type: "project" as const,
  body,
  pinned: false,
});

const skill = (slug: string, files: number) => ({
  slug,
  name: slug,
  description: "",
  body: "corpo",
  enabled: true,
  files: Array.from({ length: files }, (_, index) => ({ path: `f${index}.md`, content: "x" })),
});

describe("memories", () => {
  test("stops creating memories at the organization limit", () => {
    env.RUNELAY_MAX_MEMORIES = 2;
    expect(createMemory(account.organizationId, memory("a")).error).toBeNull();
    expect(createMemory(account.organizationId, memory("b")).error).toBeNull();
    expect(createMemory(account.organizationId, memory("c")).error?.code).toBe("QUOTA_EXCEEDED");
    expect(updateMemory(account.organizationId, "a", { body: "novo" }).error).toBeNull();
  });

  test("an import only counts slugs that do not exist yet", () => {
    env.RUNELAY_MAX_MEMORIES = 2;
    expect(createMemory(account.organizationId, memory("a")).error).toBeNull();
    const update = importMemories(account.organizationId, { memories: [memory("a", "x"), memory("b")] });
    expect(update.error).toBeNull();
    const over = importMemories(account.organizationId, { memories: [memory("c")] });
    expect(over.error?.code).toBe("QUOTA_EXCEEDED");
  });

  test("limits the size of an import", () => {
    env.RUNELAY_MAX_IMPORT_ITEMS = 1;
    const rejected = importMemories(account.organizationId, { memories: [memory("a"), memory("b")] });
    expect(rejected.error?.code).toBe("QUOTA_EXCEEDED");
    const items = importMemoryItems(account.organizationId, [memory("a"), memory("b")]);
    expect(items.created).toBe(1);
    expect(items.items[1]).toMatchObject({ slug: "b", status: "failed" });
  });

  test("keeps only the latest versions of a memory", () => {
    env.RUNELAY_MAX_MEMORY_VERSIONS = 2;
    createMemory(account.organizationId, memory("a", "v0"));
    for (const body of ["v1", "v2", "v3"]) updateMemory(account.organizationId, "a", { body });
    importMemories(account.organizationId, { memories: [memory("a", "v4")] });
    const versions = listMemoryVersions(account.organizationId, "a");
    expect(versions.data?.map((version) => version.body)).toEqual(["v3", "v2"]);
  });

  test("reports a storage failure while counting", () => {
    withQueryFault(
      (sql) => sql.startsWith("SELECT COUNT(*) AS total FROM memories"),
      () => expect(createMemory(account.organizationId, memory("a")).error?.code).toBe("STORAGE_FAILED"),
    );
  });

  test("does nothing when quotas are off", () => {
    Object.assign(env, { RUNELAY_QUOTAS: false, RUNELAY_MAX_MEMORIES: 1, RUNELAY_MAX_IMPORT_ITEMS: 1 });
    expect(importMemories(account.organizationId, { memories: [memory("a"), memory("b")] }).error).toBeNull();
  });
});

describe("skill files", () => {
  test("counts files across the organization and frees the ones being replaced", () => {
    env.RUNELAY_MAX_SKILL_FILES = 3;
    expect(createSkill(account.organizationId, skill("a", 2)).error).toBeNull();
    expect(createSkill(account.organizationId, skill("b", 2)).error?.code).toBe("QUOTA_EXCEEDED");
    expect(updateSkill(account.organizationId, "a", { files: skill("a", 3).files }).error).toBeNull();
    expect(updateSkill(account.organizationId, "a", { files: skill("a", 4).files }).error?.code).toBe("QUOTA_EXCEEDED");
    expect(updateSkill(account.organizationId, "a", { body: "novo" }).error).toBeNull();
  });

  test("a single file write replaces the same path without counting it twice", () => {
    env.RUNELAY_MAX_SKILL_FILES = 1;
    expect(createSkill(account.organizationId, skill("a", 1)).error).toBeNull();
    expect(writeSkillFile(account.organizationId, "a", { path: "f0.md", content: "y" }).error).toBeNull();
    expect(writeSkillFile(account.organizationId, "a", { path: "f1.md", content: "y" }).error?.code).toBe(
      "QUOTA_EXCEEDED",
    );
  });

  test("limits imports by item count and by files", () => {
    env.RUNELAY_MAX_SKILL_FILES = 2;
    expect(importSkills(account.organizationId, { skills: [skill("a", 3)] }).error?.code).toBe("QUOTA_EXCEEDED");
    expect(importSkills(account.organizationId, { skills: [skill("a", 2)] }).error).toBeNull();
    env.RUNELAY_MAX_IMPORT_ITEMS = 1;
    expect(importSkills(account.organizationId, { skills: [skill("a", 0), skill("b", 0)] }).error?.code).toBe(
      "QUOTA_EXCEEDED",
    );
  });

  test("reports a storage failure while counting", () => {
    withQueryFault(
      (sql) => sql.startsWith("SELECT COUNT(*) AS total FROM skill_files"),
      () => expect(createSkill(account.organizationId, skill("a", 1)).error?.code).toBe("STORAGE_FAILED"),
    );
  });

  test("keeps counting cheap when quotas are off", () => {
    env.RUNELAY_QUOTAS = false;
    env.RUNELAY_MAX_SKILL_FILES = 1;
    expect(createSkill(account.organizationId, skill("a", 3)).error).toBeNull();
    expect(db.query("SELECT COUNT(*) AS total FROM skill_files").get()).toEqual({ total: 3 });
  });
});

describe("sources", () => {
  const source = (name: string) => ({ name, config: { kind: "mcp", url: `https://${name}.example.com/mcp` } });

  test("the import schema caps the list and the service applies the import quota", async () => {
    const many = Array.from({ length: 501 }, (_, index) => source(`s${index}`));
    expect(importSourcesSchema.safeParse({ sources: many.slice(0, 500) }).success).toBe(true);
    expect(importSourcesSchema.safeParse({ sources: many }).success).toBe(false);
    env.RUNELAY_MAX_IMPORT_ITEMS = 1;
    const input = importSourcesSchema.parse({ sources: [source("one"), source("two")] });
    const actor = { authMethod: "session" as const, role: "owner" as const, viewerId: account.userId };
    const rejected = await importSources(account.organizationId, input, actor);
    expect(rejected.error?.code).toBe("QUOTA_EXCEEDED");
  });
});
