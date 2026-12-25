import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { SourceView } from "@runelay/shared";
import { withQueryFaultAsync } from "../../../../test/db-fault-helpers";
import { connectGateway, startMcpUpstream, textOf } from "../../../../test/gateway-helpers";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { withEnv } from "../../../../test/sources-helpers";
import { joinTeam } from "../../../../test/team-helpers";

type ContextEntry = {
  source: string;
  memories: { slug: string; name: string; description: string }[];
  skills: { slug: string; name: string; description: string }[];
};

type SearchResult = { name: string; context?: ContextEntry }[];

const upstream = startMcpUpstream();
const restores: (() => void)[] = [];

let owner: TestAccount;
let teammate: TestAccount;
let ownerGateway: Client;
let teammateGateway: Client;

const post = (account: TestAccount, path: string, json: Record<string, unknown>) =>
  call(path, { method: "POST", cookie: account.cookie, json });

const search = async (client: Client, args: Record<string, unknown>) =>
  JSON.parse(textOf(await client.callTool({ name: "search_tools", arguments: args }))) as SearchResult;

beforeAll(async () => {
  restores.push(withEnv("RUNELAY_ALLOW_PRIVATE_URLS", true), withEnv("RUNELAY_ENABLE_EXECUTE", false));
  owner = await signUp("Context Owner");
  teammate = await joinTeam(owner, "Context Teammate");
  const config = { kind: "mcp", url: upstream.url("/mcp") };
  expect((await post(owner, "/v1/sources", { name: "remote", config })).status).toBe(201);
  expect((await post(owner, "/v1/sources", { name: "mine", config, visibility: "private" })).status).toBe(201);
  const memory = { type: "project", body: "Always paginate." };
  expect(
    (
      await post(owner, "/v1/memories", {
        slug: "remote-rules",
        name: "Remote rules",
        description: "How to call remote",
        ...memory,
      })
    ).status,
  ).toBe(201);
  expect(
    (await post(teammate, "/v1/memories", { slug: "teammate-tips", name: "Tips", visibility: "private", ...memory }))
      .status,
  ).toBe(201);
  expect(
    (
      await post(owner, "/v1/skills", {
        slug: "remote-flow",
        name: "Remote flow",
        description: "Steps",
        body: "1. echo",
      })
    ).status,
  ).toBe(201);
  expect(
    (await post(owner, "/v1/skills", { slug: "old-flow", name: "Old flow", body: "off", enabled: false })).status,
  ).toBe(201);
  const shared = { names: ["remote"], memories: ["remote-rules"], skills: ["remote-flow", "old-flow"] };
  expect((await post(owner, "/v1/sources/bulk/context", shared)).status).toBe(200);
  expect(
    (await post(teammate, "/v1/sources/bulk/context", { names: ["remote"], memories: ["teammate-tips"] })).status,
  ).toBe(200);
  ownerGateway = await connectGateway((await createApiKey(owner, "owner-gateway")).key);
  teammateGateway = await connectGateway((await createApiKey(teammate, "teammate-gateway")).key);
});

afterAll(async () => {
  await ownerGateway.close();
  await teammateGateway.close();
  for (const restore of restores.reverse()) restore();
  upstream.server.stop(true);
});

describe("search_tools context", () => {
  test("the first tool of a linked source carries its memories and enabled skills", async () => {
    const tools = await search(ownerGateway, { source: "remote" });
    expect(tools.length).toBeGreaterThan(1);
    expect(tools[0]?.context).toEqual({
      source: "remote",
      memories: [{ slug: "remote-rules", name: "Remote rules", description: "How to call remote" }],
      skills: [{ slug: "remote-flow", name: "Remote flow", description: "Steps" }],
    });
    expect(tools.slice(1).every((tool) => tool.context === undefined)).toBe(true);
  });

  test("a private memory shows up only for its owner", async () => {
    const tools = await search(teammateGateway, { source: "remote" });
    expect(tools[0]?.context?.memories.map((memory) => memory.slug)).toEqual(["remote-rules", "teammate-tips"]);
  });

  test("a private source is out of the teammate's search and calls", async () => {
    const own = await search(ownerGateway, { query: "echo" });
    expect(own.map((tool) => tool.name)).toEqual(expect.arrayContaining(["remote.echo", "mine.echo"]));
    expect(own.find((tool) => tool.name.startsWith("mine."))?.context).toBeUndefined();
    const theirs = await search(teammateGateway, { query: "echo" });
    expect(theirs.map((tool) => tool.name)).not.toContain("mine.echo");
    const called = await teammateGateway.callTool({ name: "call_tool", arguments: { name: "mine.echo", args: {} } });
    expect(called.isError).toBe(true);
    expect(textOf(called)).toContain("search_tools");
  });

  test("list_connections exposes the visible context of each source", async () => {
    const result = await teammateGateway.callTool({ name: "list_connections", arguments: {} });
    const views = JSON.parse(textOf(result)) as SourceView[];
    expect(views.map((view) => view.name)).toEqual(["remote"]);
    expect(views[0]?.context).toEqual({
      memories: ["remote-rules", "teammate-tips"],
      skills: ["old-flow", "remote-flow"],
    });
  });

  test("a storage failure while reading context is reported", async () => {
    const result = await withQueryFaultAsync(
      (sql) => sql.includes("FROM source_context sc") && sql.includes("COALESCE(m.name, k.name)"),
      () => ownerGateway.callTool({ name: "search_tools", arguments: { source: "remote" } }),
    );
    expect(result.isError).toBe(true);
  });
});

describe("codemode.search context", () => {
  const codeSearch = async (client: Client, query: string) => {
    const restore = withEnv("RUNELAY_ENABLE_EXECUTE", true);
    try {
      const code = `return (await codemode.search({ query: ${JSON.stringify(query)} })).data;`;
      const result = await client.callTool({ name: "execute", arguments: { code } });
      expect(result.isError).toBeFalsy();
      return (JSON.parse(textOf(result)) as { result: { path: string; context?: ContextEntry }[] }).result;
    } finally {
      restore();
    }
  };

  test("the first method of a linked account carries the context the viewer can see", async () => {
    const own = await codeSearch(ownerGateway, "remote echo");
    const linked = own.filter((entry) => entry.context);
    expect(linked.map((entry) => entry.context?.source)).toEqual(["remote"]);
    expect(linked[0]?.context?.memories.map((memory) => memory.slug)).toEqual(["remote-rules"]);
    const theirs = await codeSearch(teammateGateway, "echo");
    expect(theirs.map((entry) => entry.path)).not.toContain("mine.echo");
    expect(theirs.find((entry) => entry.context)?.context?.memories.map((memory) => memory.slug)).toEqual([
      "remote-rules",
      "teammate-tips",
    ]);
  });
});

describe("search_tools without context", () => {
  test("an unlinked source returns plain tools", async () => {
    const response = await call("/v1/sources/remote", { cookie: owner.cookie });
    expect((await body<SourceView>(response)).data.context.memories).toContain("remote-rules");
    await post(owner, "/v1/sources/bulk/context", { names: ["remote"], mode: "replace" });
    const tools = await search(ownerGateway, { source: "remote" });
    expect(tools.map((tool) => tool.name)).toContain("remote.echo");
    expect(tools.every((tool) => tool.context === undefined)).toBe(true);
  });
});
