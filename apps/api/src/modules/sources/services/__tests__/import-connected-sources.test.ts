import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { db } from "@/db/connection";
import {
  findSource,
  insertSource,
  updateSourceOwner,
  updateStatus,
} from "@/modules/sources/repositories/source.repository";
import { importSources } from "@/modules/sources/services/source.service";
import type { SourceActor } from "@/modules/sources/types/source-policy.types";
import { dnsResolver } from "@/modules/sources/utils/private-address";
import { withQueryFaultAsync } from "../../../../../test/db-fault-helpers";

const actor: SourceActor = { viewerId: "viewer", role: "owner", authMethod: "session" };
const configOf = (host: string) => ({ kind: "mcp" as const, url: `https://${host}/mcp`, headers: {} });
const isBatchedRead = (sql: string) => sql.includes("name IN (SELECT value FROM json_each(?)) AND status = 'ok'");
const isViewRead = (sql: string) => sql.includes("LEFT JOIN json_each(?) catalog");

let lookups = Promise.withResolvers<void>();
let lookup: ReturnType<typeof spyOn>;

const seed = (organizationId: string, name: string, connected = true) => {
  expect(insertSource(organizationId, { name, config: configOf("stored.example") }).error).toBeNull();
  if (connected) updateStatus({ organizationId, name }, { status: "ok", error: null, toolCount: 1 });
};

const importNames = (organizationId: string, names: string[]) =>
  importSources(
    organizationId,
    { sources: names.map((name) => ({ name, config: configOf(name === "slow" ? "slow.example" : "next.example") })) },
    actor,
  );

const hostOf = (organizationId: string, name: string) => {
  const config = findSource({ organizationId, name }).data?.config;
  return config?.kind === "mcp" ? new URL(config.url).hostname : null;
};

beforeAll(() => {
  lookup = spyOn(dnsResolver, "lookup").mockImplementation((async (host: string) => {
    if (host === "slow.example") await lookups.promise;
    return [];
  }) as unknown as typeof dnsResolver.lookup);
});

afterAll(() => {
  lookup.mockRestore();
});

const importWithChangesDuringLookup = async (organizationId: string) => {
  lookups = Promise.withResolvers<void>();
  for (const name of ["stays", "drops", "hides", "breaks"]) seed(organizationId, name);
  seed(organizationId, "connects", false);
  seed(organizationId, "elsewhere", false);
  seed(`${organizationId}-other`, "elsewhere");
  seed(organizationId, "private_other");
  updateSourceOwner({ organizationId, name: "private_other" }, "teammate");
  const names = ["stays", "slow", "drops", "hides", "breaks", "connects", "elsewhere", "private_other", "stays"];
  const pending = importNames(organizationId, names);
  await Bun.sleep(5);
  updateStatus({ organizationId, name: "drops" }, { status: "needs_auth", error: "expired" });
  updateStatus({ organizationId, name: "connects" }, { status: "ok", error: null });
  updateSourceOwner({ organizationId, name: "hides" }, "teammate");
  db.query("UPDATE sources SET oauth = 'broken' WHERE organization_id = ? AND name = 'breaks'").run(organizationId);
  lookups.resolve();
  const result = await pending;
  return { result, hosts: Object.fromEntries(names.map((name) => [name, hostOf(organizationId, name)])) };
};

const expectCurrentStatus = ({ result, hosts }: Awaited<ReturnType<typeof importWithChangesDuringLookup>>) => {
  expect(result.data?.connected).toEqual(["stays", "connects"]);
  expect(result.data?.skipped.map(({ name }) => name)).toEqual(["private_other"]);
  expect(hosts).toEqual({
    stays: "stored.example",
    slow: "slow.example",
    drops: "next.example",
    hides: "next.example",
    breaks: null,
    connects: "stored.example",
    elsewhere: "next.example",
    private_other: "stored.example",
  });
};

test("import decides with the status, visibility and readable credentials left after the policy lookups", async () => {
  expectCurrentStatus(await importWithChangesDuringLookup("org-import-race"));
});

test("import keeps the same decisions when the batched read fails", async () => {
  expectCurrentStatus(
    await withQueryFaultAsync(isBatchedRead, () => importWithChangesDuringLookup("org-import-fault")),
  );
});

test("import rechecks 100 connected sources with one query", async () => {
  const organizationId = "org-import-count";
  const names = Array.from({ length: 100 }, (_, index) => `source_${index}`);
  for (const name of names) seed(organizationId, name);
  const queries = spyOn(db, "query");
  try {
    const result = await importNames(organizationId, names);
    const statements = queries.mock.calls.map(([sql]) => sql);
    expect(result.data).toEqual({ imported: names, connected: names, skipped: [] });
    expect(statements.filter(isViewRead)).toHaveLength(100);
    expect(statements.filter(isBatchedRead)).toHaveLength(1);
  } finally {
    queries.mockRestore();
  }
});
