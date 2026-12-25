import { afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { env } from "@/config/env";
import { db } from "@/db/connection";
import { FOLDER_LIST_SQL } from "@/modules/memory-folders/constants/memory-folder.constants";
import { call, resetDatabase, signUp, type TestAccount } from "../../../../test/helpers";

const executeEnabled = env.RUNELAY_ENABLE_EXECUTE;
let account: TestAccount;

const message = (method: string, id?: number, params?: unknown) => ({ jsonrpc: "2.0", id, method, params });

const initialize = message("initialize", 1, {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "test", version: "1" },
});

const contextReads = async (json: unknown) => {
  const spy = spyOn(db, "query");
  try {
    const response = await call("/v1/mcp", {
      method: "POST",
      cookie: account.cookie,
      headers: { accept: "application/json, text/event-stream" },
      json,
    });
    const text = await response.text();
    const count = (matches: (sql: string) => boolean) => spy.mock.calls.filter(([sql]) => matches(sql)).length;
    return {
      text,
      instructions: count((sql) => sql === FOLDER_LIST_SQL),
      descriptions: count((sql) => sql.includes("FROM sources WHERE organization_id = ? AND enabled = 1")),
    };
  } finally {
    spy.mockRestore();
  }
};

beforeAll(async () => {
  resetDatabase();
  account = await signUp("Lazy");
  const rule = { slug: "lazy-rule", name: "Lazy rule", type: "feedback", body: "Always.", pinned: true };
  expect((await call("/v1/memories", { method: "POST", cookie: account.cookie, json: rule })).status).toBe(201);
});

afterEach(() => {
  env.RUNELAY_ENABLE_EXECUTE = executeEnabled;
});

describe.each([true, false])("gateway context with execute %p", (enabled) => {
  test("each text is built only for the answer that carries it", async () => {
    env.RUNELAY_ENABLE_EXECUTE = enabled;
    const { text, ...reads } = await contextReads(initialize);
    expect(JSON.parse(text).result.instructions).toContain("- Lazy rule (lazy-rule)");
    expect(reads).toEqual({ instructions: 1, descriptions: 0 });
    for (const json of [message("ping", 1), message("notifications/initialized"), message("nope", 1)])
      expect(await contextReads(json)).toMatchObject({ instructions: 0, descriptions: 0 });
    for (const json of [message("tools/list", 1), [message("tools/list", 1), message("tools/list", 2)]])
      expect(await contextReads(json)).toMatchObject({ instructions: 0, descriptions: enabled ? 1 : 0 });
  });

  test("a batch lists the same tools as a single message", async () => {
    env.RUNELAY_ENABLE_EXECUTE = enabled;
    const single = JSON.parse((await contextReads(message("tools/list", 1))).text);
    const batch = JSON.parse((await contextReads([message("ping", 2), message("tools/list", 1)])).text);
    expect(batch).toContainEqual(single);
    expect(single.result.tools.every(({ description }: { description?: string }) => description)).toBe(true);
  });
});
