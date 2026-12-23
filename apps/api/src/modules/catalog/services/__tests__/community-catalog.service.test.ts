import { afterEach, beforeAll, beforeEach, expect, setSystemTime, spyOn, test } from "bun:test";
import type { CatalogView } from "@runelay/shared";
import { db } from "@/db/connection";
import {
  COMMUNITY_CATALOG_SETTING_KEY,
  COMMUNITY_CATALOG_TTL_MS,
  COMMUNITY_CATALOG_URL,
} from "@/modules/catalog/constants/community.constants";
import {
  refreshCommunityCatalog,
  resetCommunityCatalog,
  startCommunityCatalog,
} from "@/modules/catalog/services/community-catalog.service";
import { communityEntry } from "@/modules/catalog/utils/__tests__/fixtures";
import { catalogByUrlHash } from "@/modules/catalog/utils/catalog-index";
import { storeSetting } from "@/modules/system/repositories/settings.repository";
import { body, call, signUp, type TestAccount } from "../../../../../test/helpers";
import { withEnv } from "../../../../../test/sources-helpers";

const NOW = new Date("2026-12-23T12:00:00Z").getTime();
const { $schema: _schema, ...remoteEntry } = communityEntry();

let account: TestAccount;
let restores: (() => void)[] = [];

const mockList = (respond: () => Promise<Response>) => {
  const spy = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(respond, { preconnect: globalThis.fetch.preconnect }),
  );
  restores.push(() => spy.mockRestore());
  return spy;
};

const listOf = (entries: unknown) => async () => Response.json({ data: { entries }, error: null });

const communityIds = async () => {
  const { data } = await body<CatalogView>(await call("/v1/catalog", { cookie: account.cookie }));
  return data.sections.find((section) => section.id === "community")?.items.map((item) => item.id) ?? [];
};

const settled = () => new Promise((resolve) => setImmediate(resolve));

beforeAll(async () => {
  account = await signUp("Community Owner");
});

beforeEach(() => {
  setSystemTime(NOW);
  db.run("DELETE FROM settings WHERE key = ?", [COMMUNITY_CATALOG_SETTING_KEY]);
  restores = [withEnv("RUNELAY_COMMUNITY_CATALOG", true)];
  resetCommunityCatalog();
});

afterEach(() => {
  for (const restore of restores.reverse()) restore();
  resetCommunityCatalog();
  setSystemTime();
});

test("lists the connectors approved on runelay cloud and asks again only after the ttl", async () => {
  const spy = mockList(listOf([remoteEntry]));
  expect(await communityIds()).toEqual(["acme-crm"]);
  expect(await communityIds()).toEqual(["acme-crm"]);
  expect(spy).toHaveBeenCalledTimes(1);
  expect(spy.mock.calls[0]?.[0]).toBe(COMMUNITY_CATALOG_URL);
  expect(catalogByUrlHash()).toContain(String(remoteEntry.icon));

  setSystemTime(NOW + COMMUNITY_CATALOG_TTL_MS);
  mockList(listOf([]));
  expect(await communityIds()).toEqual([]);
});

test("shares one request between concurrent readers", async () => {
  const spy = mockList(listOf([remoteEntry]));
  await Promise.all([refreshCommunityCatalog(), refreshCommunityCatalog()]);
  expect(spy).toHaveBeenCalledTimes(1);
});

test("keeps the last list when the request fails or answers something else", async () => {
  mockList(listOf([remoteEntry]));
  expect(await communityIds()).toEqual(["acme-crm"]);
  const failures = [
    () => Promise.reject(new Error("offline")),
    async () => new Response("down", { status: 502 }),
    async () => new Response("<html>"),
    async () => Response.json(null),
    listOf("nope"),
  ];
  for (const [index, failure] of failures.entries()) {
    setSystemTime(NOW + (index + 1) * COMMUNITY_CATALOG_TTL_MS);
    mockList(failure);
    expect(await communityIds()).toEqual(["acme-crm"]);
  }
});

test("starts from the stored list when there is no network", async () => {
  mockList(listOf([remoteEntry]));
  await refreshCommunityCatalog();
  resetCommunityCatalog();
  mockList(() => Promise.reject(new Error("offline")));
  startCommunityCatalog();
  await settled();
  expect(await communityIds()).toEqual(["acme-crm"]);
});

test("falls back to the embedded list when nothing valid is stored", async () => {
  mockList(() => Promise.reject(new Error("offline")));
  for (const stored of ["{broken", "{}"]) {
    resetCommunityCatalog();
    storeSetting(COMMUNITY_CATALOG_SETTING_KEY, stored);
    startCommunityCatalog();
    await settled();
    expect(await communityIds()).toContain("guara-cloud");
  }
});

test("never calls runelay cloud when RUNELAY_COMMUNITY_CATALOG is off", async () => {
  restores.push(withEnv("RUNELAY_COMMUNITY_CATALOG", false));
  const spy = mockList(listOf([remoteEntry]));
  startCommunityCatalog();
  expect(await communityIds()).toContain("guara-cloud");
  expect(spy).not.toHaveBeenCalled();
});
