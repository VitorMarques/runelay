import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { ContextBriefView, ContextHitView, MemoryFolderView, MemoryView } from "@runelay/shared";
import {
  BRIEF_FOLDER_HINT,
  BRIEF_MAX_CHARS,
  BRIEF_PINNED_TITLE,
  BRIEF_TRUNCATED,
  BRIEF_UNFILED_TITLE,
  FOLDER_INSTRUCTIONS,
} from "@/modules/context/constants/context.constants";
import { pinnedInstructions, searchContext } from "@/modules/context/services/context.service";
import { moveMemories, writeMemory } from "@/modules/memories/services/memory.service";
import { createAccount } from "../../../../test/account-helpers";
import { withQueryFault } from "../../../../test/db-fault-helpers";
import { connectGateway, textOf } from "../../../../test/gateway-helpers";
import { body, call, createApiKey, type TestAccount } from "../../../../test/helpers";
import { withEnv } from "../../../../test/sources-helpers";

let owner: TestAccount;
let gateway: Client;
let ops: MemoryFolderView;
let deploys: MemoryFolderView;

const post = async <T>(path: string, json: Record<string, unknown>) =>
  (await body<T>(await call(path, { method: "POST", cookie: owner.cookie, json }))).data;

const tool = async (name: string, args: Record<string, unknown>) => {
  const result = await gateway.callTool({ name, arguments: args });
  return { isError: Boolean(result.isError), text: textOf(result) };
};

let restoreExecute: () => void;

beforeAll(async () => {
  restoreExecute = withEnv("RUNELAY_ENABLE_EXECUTE", false);
  owner = await createAccount("Folder Context");
  ops = await post<MemoryFolderView>("/v1/memory-folders", { name: "Ops", color: "orange" });
  deploys = await post<MemoryFolderView>("/v1/memory-folders", { name: "Deploys", color: "red", parentId: ops.id });
  await post("/v1/memory-folders", { name: "Empty", color: "gray" });
  const note = { type: "project", body: "garnet pipeline" };
  await post("/v1/memories", { slug: "ops-runbook", name: "Runbook", folderId: ops.id, ...note });
  await post("/v1/memories", { slug: "friday-deploy", name: "Friday deploy", folderId: deploys.id, ...note });
  await post("/v1/memories", { slug: "loose-garnet", name: "Loose garnet", ...note });
  await post("/v1/memories", { slug: "golden-ops", name: "Golden", pinned: true, folderId: ops.id, ...note });
  await post("/v1/skills", { slug: "garnet-skill", name: "Garnet skill", body: "garnet" });
  gateway = await connectGateway((await createApiKey(owner, "folders")).key);
});

afterAll(async () => {
  await gateway.close();
  restoreExecute();
});

describe("write_memory with folders", () => {
  test("files a memory by folder name and refuses an unknown folder with the list", async () => {
    const written = await tool("write_memory", { slug: "agent-note", body: "garnet from agent", folder: "deploys" });
    expect(written.isError).toBe(false);
    expect((JSON.parse(written.text) as MemoryView).folderId).toBe(deploys.id);
    const moved = await tool("write_memory", { slug: "agent-note", body: "garnet again", folderId: null });
    expect((JSON.parse(moved.text) as MemoryView).folderId).toBeNull();
    const unknown = await tool("write_memory", { slug: "agent-note", body: "x", folder: "Nowhere" });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toContain("Ops");
    expect(unknown.text).toContain("Deploys");
  });

  test("rejects folder and folderId together", () => {
    const both = writeMemory(owner.organizationId, { slug: "both-note", body: "x", folder: "Ops", folderId: ops.id });
    expect(both.error?.code).toBe("INVALID_INPUT");
  });
});

describe("search_context by folder", () => {
  test("scopes hits to the folder and its subfolders, skipping skills", async () => {
    const scoped = await tool("search_context", { query: "garnet", folder: "Ops" });
    const hits = JSON.parse(scoped.text) as ContextHitView[];
    expect(hits.map((hit) => hit.slug).sort()).toEqual(["friday-deploy", "golden-ops", "ops-runbook"]);
    const all = searchContext(owner.organizationId, { query: "garnet", limit: 20 });
    expect(all.data?.some((hit) => hit.kind === "skill")).toBe(true);
  });

  test("labels each hit with its folder, parent first for subfolders", () => {
    const hits = searchContext(owner.organizationId, { query: "garnet", limit: 20 }).data ?? [];
    const folderOf = (slug: string) => hits.find((hit) => hit.slug === slug);
    expect(folderOf("ops-runbook")).toMatchObject({ folderId: ops.id, folder: "Ops", type: "project" });
    expect(folderOf("friday-deploy")).toMatchObject({ folderId: deploys.id, folder: "Ops / Deploys" });
    expect(folderOf("loose-garnet")).toMatchObject({ folderId: null, folder: null });
    expect(folderOf("garnet-skill")).toMatchObject({ type: null, folderId: null, folder: null });
  });

  test("lists the whole folder for a query without tokens", () => {
    const listed = searchContext(owner.organizationId, { query: "*", folder: deploys.id, limit: 10 });
    expect(listed.data).toEqual([
      {
        kind: "memory",
        slug: "friday-deploy",
        name: "Friday deploy",
        description: "",
        snippet: "",
        type: "project",
        folderId: deploys.id,
        folder: "Ops / Deploys",
        updatedAt: expect.any(String),
      },
    ]);
  });

  test("lists a parent folder with its subfolders, pinned first, without another organization's folder", async () => {
    const parent = searchContext(owner.organizationId, { query: "*", folder: ops.id, limit: 10 });
    expect(parent.data?.[0]?.slug).toBe("golden-ops");
    expect(parent.data?.map((hit) => hit.slug).sort()).toEqual(["friday-deploy", "golden-ops", "ops-runbook"]);
    const other = await createAccount("Other Folder Context");
    expect(searchContext(other.organizationId, { query: "*", folder: ops.id, limit: 10 }).error).not.toBeNull();
  });

  test("returns nothing for skills in a folder and errors for an unknown folder", async () => {
    expect(
      searchContext(owner.organizationId, { query: "garnet", kind: "skill", folder: "Ops", limit: 5 }).data,
    ).toEqual([]);
    const unknown = await tool("search_context", { query: "garnet", folder: "Nowhere" });
    expect(unknown.isError).toBe(true);
  });
});

describe("brief and instructions grouped by folder", () => {
  test("the brief lists folders with counts, subfolders under their parent and unfiled last", async () => {
    const { data } = await body<ContextBriefView>(await call("/v1/context/brief", { cookie: owner.cookie }));
    const { markdown } = data;
    expect(markdown).toContain("### Ops (1)\n- Runbook (`ops-runbook`)");
    expect(markdown).toContain("### Ops / Deploys (1)\n- Friday deploy (`friday-deploy`)");
    expect(markdown).toContain(`### ${BRIEF_UNFILED_TITLE} (2)`);
    expect(markdown).not.toContain("### Empty");
    expect(markdown.indexOf("### Ops (1)")).toBeLessThan(markdown.indexOf(`### ${BRIEF_UNFILED_TITLE}`));
    expect(markdown).toContain(BRIEF_FOLDER_HINT);
  });

  test("each folder gets a share of the budget so the first one cannot hide the others", async () => {
    const crowded = await createAccount("Crowded Folders");
    const create = async (name: string) =>
      (
        await body<MemoryFolderView>(
          await call("/v1/memory-folders", { method: "POST", cookie: crowded.cookie, json: { name, color: "blue" } }),
        )
      ).data;
    const big = await create("Big");
    const small = await create("Small");
    const memories = [
      ...Array.from({ length: 60 }, (_, index) => ({ slug: `big-${index}`, name: `Big ${index}` })),
      { slug: "small-one", name: "Small one" },
      { slug: "small-two", name: "Small two" },
    ].map((memory) => ({ ...memory, description: "d".repeat(300), type: "project", body: "" }));
    await call("/v1/memories/import", { method: "POST", cookie: crowded.cookie, json: { memories } });
    moveMemories(crowded.organizationId, { slugs: memories.slice(0, 60).map(({ slug }) => slug), folderId: big.id });
    moveMemories(crowded.organizationId, { slugs: ["small-one", "small-two"], folderId: small.id });
    const { markdown } = (await body<ContextBriefView>(await call("/v1/context/brief", { cookie: crowded.cookie })))
      .data;
    expect(markdown).toContain("### Big (60)");
    expect(markdown).toContain(BRIEF_TRUNCATED);
    expect(markdown).toContain("### Small (2)\n");
    expect(markdown).toContain("- Small one (`small-one`)");
    expect(markdown).toContain("- Small two (`small-two`)");
    expect(markdown).toContain(`${FOLDER_INSTRUCTIONS}: Big (60), Small (2).`);
    expect(markdown.length).toBeLessThanOrEqual(BRIEF_MAX_CHARS);
  });

  test("the MCP instructions name the folders after the golden rules", () => {
    const rendered = pinnedInstructions(owner.organizationId, 2_000).data ?? "";
    expect(rendered).toStartWith("## Regras de ouro\n- Golden (golden-ops)\n\nMemory folders");
    expect(rendered).toContain("Ops (2), Ops / Deploys (1), Empty (0).");
    const tight = pinnedInstructions(owner.organizationId, 60).data ?? "";
    expect(tight).toEndWith("...");
  });

  test("folder failures surface as STORAGE_FAILED", () => {
    const org = owner.organizationId;
    const listing = withQueryFault(
      (sql) => sql.includes("ORDER BY f.position"),
      () => pinnedInstructions(org, 2_000),
    );
    expect(listing.error?.code).toBe("STORAGE_FAILED");
    const scope = withQueryFault(
      (sql) => sql.includes("f.name = ?2"),
      () => searchContext(org, { query: "garnet", folder: "Ops", limit: 5 }),
    );
    expect(scope.error?.code).toBe("STORAGE_FAILED");
    const move = withQueryFault(
      (sql) => sql.startsWith("UPDATE memories SET folder_id = ?"),
      () => moveMemories(org, { slugs: ["ops-runbook"], folderId: null }),
    );
    expect(move.error?.code).toBe("STORAGE_FAILED");
    const resolve = withQueryFault(
      (sql) => sql.includes("f.name = ?2"),
      () => writeMemory(org, { slug: "fault-note", body: "x", folder: "Ops" }),
    );
    expect(resolve.error?.code).toBe("STORAGE_FAILED");
    const filed = withQueryFault(
      (sql) => sql.includes("FROM memory_folders f WHERE f.organization_id = ? AND f.id = ?"),
      () => moveMemories(org, { slugs: ["ops-runbook"], folderId: ops.id }),
    );
    expect(filed.error?.code).toBe("STORAGE_FAILED");
  });
});

describe("brief filtered by folder", () => {
  test("a folder filter keeps only unfiled memories and that folder with its subfolders", async () => {
    const other = await post<MemoryFolderView>("/v1/memory-folders", { name: "Other", color: "blue" });
    await post("/v1/memories", {
      slug: "other-note",
      name: "Other note",
      folderId: other.id,
      type: "project",
      body: "x",
    });
    const scoped = async (query: string) =>
      (await body<ContextBriefView>(await call(`/v1/context/brief${query}`, { cookie: owner.cookie }))).data.markdown;
    const full = await scoped("?folder=ops");
    expect(full).toContain("### Ops (1)\n- Runbook (`ops-runbook`)");
    expect(full).toContain("### Ops / Deploys (1)");
    expect(full).toContain(`### ${BRIEF_UNFILED_TITLE} (2)`);
    expect(full).not.toContain("other-note");
    expect(full).toContain(BRIEF_PINNED_TITLE);
    expect(await scoped(`?folder=${deploys.id}`)).not.toContain("ops-runbook");
    const index = await scoped("?folder=Ops&scope=index");
    expect(index).toStartWith("## Índice de memórias\n### Ops (1)");
    expect(index).not.toContain(BRIEF_PINNED_TITLE);
    expect(index).not.toContain(BRIEF_FOLDER_HINT);
    expect(index).not.toContain("other-note");
    const unknown = await call("/v1/context/brief?folder=Nowhere", { cookie: owner.cookie });
    expect(unknown.status).toBe(404);
    expect((await body(unknown)).error?.code).toBe("MEMORY_FOLDER_NOT_FOUND");
  });
});
