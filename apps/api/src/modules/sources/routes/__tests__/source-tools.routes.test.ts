import { afterAll, beforeAll, expect, test } from "bun:test";
import type { SourceToolsView } from "@runelay/shared";
import { db } from "@/db/connection";
import { createAccount } from "../../../../../test/account-helpers";
import { openApiSpec, startOpenApiUpstream } from "../../../../../test/gateway-helpers";
import { body, call, type TestAccount } from "../../../../../test/helpers";
import { closedUrl, withEnv } from "../../../../../test/sources-helpers";

const upstream = startOpenApiUpstream();
let account: TestAccount;
let restore: () => void;

const tools = async (search = "", name = "shop") => {
  const response = await call(`/v1/sources/${name}/tools${search}`, { cookie: account.cookie });
  return { status: response.status, ...(await body<SourceToolsView>(response)) };
};

beforeAll(async () => {
  restore = withEnv("RUNELAY_ALLOW_PRIVATE_URLS", true);
  account = await createAccount("Tools Owner");
  await call("/v1/sources", {
    method: "POST",
    cookie: account.cookie,
    json: {
      name: "shop",
      config: { kind: "openapi", spec: JSON.stringify(openApiSpec()), baseUrl: upstream.url("") },
    },
  });
});

afterAll(() => {
  restore();
  upstream.server.stop(true);
});

test("pages through every tool with its access counts", async () => {
  const first = await tools("?limit=2");
  expect(first.data.items).toHaveLength(2);
  expect(first.data.nextCursor).toBe(2);
  expect(first.data.counts.read + first.data.counts.write).toBe(first.data.counts.all);
  const second = await tools("?limit=2&cursor=2");
  expect(second.data.items).toHaveLength(2);
  expect(new Set([...first.data.items, ...second.data.items].map(({ name }) => name)).size).toBe(4);
});

test("filters by access and query on the server", async () => {
  const write = await tools("?access=write");
  expect(write.data.total).toBe(write.data.counts.write);
  expect(write.data.items.map(({ name }) => name).sort()).toEqual(["create_item", "put__items"]);
  expect(write.data.items.every(({ readOnly }) => !readOnly)).toBe(true);
  const { data } = await tools("?query=getItem&access=read");
  expect(data.items[0]).toMatchObject({ name: "getItem", readOnly: true });
  expect(data.items[0]?.params.find(({ name }) => name === "id")).toEqual({
    name: "id",
    type: "string",
    description: null,
    required: true,
  });
  expect((await tools("?query=zzzzzz")).data).toMatchObject({ items: [], total: 0, nextCursor: null });
});

test("lists nothing while the connection waits for a login", async () => {
  db.run("UPDATE sources SET status = 'needs_auth' WHERE organization_id = ? AND name = 'shop'", [
    account.organizationId,
  ]);
  expect((await tools()).data.counts).toEqual({ all: 0, read: 0, write: 0 });
});

test("reports missing sources and failed connections", async () => {
  expect((await tools("", "missing")).status).toBe(404);
  await call("/v1/sources", {
    method: "POST",
    cookie: account.cookie,
    json: { name: "down", config: { kind: "mcp", url: closedUrl() } },
  });
  expect((await tools("", "down")).error).not.toBeNull();
});
