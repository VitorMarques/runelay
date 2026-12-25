import { describe, expect, setSystemTime, test } from "bun:test";
import { EXECUTE_CONCURRENCY, EXECUTE_LIMITS, MCP_RATE_WINDOW_MS } from "@/modules/gateway/constants/sandbox.constants";
import { runInSandbox } from "@/modules/gateway/sandbox/run-in-sandbox";
import {
  acquireExecuteSlot,
  consumeMessages,
  countMessages,
  trackedMessageKeys,
} from "@/modules/gateway/services/gateway-limits";

describe("sandbox isolation", () => {
  test("an infinite loop in the guest does not block the main thread", async () => {
    let ticks = 0;
    const interval = setInterval(() => {
      ticks += 1;
    }, 20);
    const result = await runInSandbox("while (true) {}", {}, { ...EXECUTE_LIMITS, cpuMs: 600, wallMs: 2_000 });
    clearInterval(interval);
    expect(result.error?.message).toContain("processamento");
    expect(ticks).toBeGreaterThan(10);
  });
});

describe("execute concurrency", () => {
  test("rejects past the per-organization limit and frees slots on release", () => {
    const releases = Array.from({ length: EXECUTE_CONCURRENCY.perOrganization }, () => acquireExecuteSlot("org-a"));
    expect(releases.every((slot) => slot.error === null)).toBe(true);
    expect(acquireExecuteSlot("org-a").error?.code).toBe("RATE_LIMITED");
    const other = acquireExecuteSlot("org-b");
    expect(other.error).toBeNull();
    other.data?.();
    releases[0]?.data?.();
    releases[0]?.data?.();
    const again = acquireExecuteSlot("org-a");
    expect(again.error).toBeNull();
    again.data?.();
    for (const slot of releases.slice(1)) slot.data?.();
  });

  test("rejects past the per-process limit", () => {
    const slots = Array.from({ length: EXECUTE_CONCURRENCY.perProcess }, (_, index) =>
      acquireExecuteSlot(`org-${index}`),
    );
    expect(slots.every((slot) => slot.error === null)).toBe(true);
    expect(acquireExecuteSlot("org-extra").error?.code).toBe("RATE_LIMITED");
    for (const slot of slots) slot.data?.();
    const freed = acquireExecuteSlot("org-extra");
    expect(freed.error).toBeNull();
    freed.data?.();
  });
});

describe("message rate limit", () => {
  test("counts every JSON-RPC message of a batch", async () => {
    const batch = new Request("http://x/v1/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify([{ id: 1 }, { id: 2 }, { id: 3 }]),
    });
    expect(await countMessages(batch)).toBe(3);
    expect(await batch.json()).toHaveLength(3);
    const single = new Request("http://x/v1/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(await countMessages(single)).toBe(1);
    expect(await countMessages(new Request("http://x/v1/mcp"))).toBe(1);
  });

  test("counts a request with an invalid JSON body as one message", async () => {
    const invalid = new Request("http://x/v1/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    expect(await countMessages(invalid)).toBe(1);
  });

  test("drops inactive keys without evicting outstanding messages or retaining rejected batches", () => {
    const start = Math.ceil(performance.now()) + 2 * MCP_RATE_WINDOW_MS;
    consumeMessages("inactive", 2, 3, start);
    consumeMessages("active", 1, 3, start);
    consumeMessages("active", 2, 3, start + 5_500);
    const now = start + MCP_RATE_WINDOW_MS;
    expect(consumeMessages("oversized", 4, 3, now)).toEqual({ allowed: false, retryAfter: 60 });
    expect(trackedMessageKeys()).toBe(1);
    expect(consumeMessages("active", 2, 3, now)).toEqual({ allowed: false, retryAfter: 6 });
    expect(consumeMessages("active", 1, 3, now)).toEqual({ allowed: true, retryAfter: 0 });
    expect(consumeMessages("active", 2, 3, now + 5_500)).toEqual({ allowed: true, retryAfter: 0 });
  });

  test("keeps the quota when the system clock changes within the window", () => {
    try {
      expect(consumeMessages("clock", 3, 3).allowed).toBe(true);
      for (const offset of [2 * MCP_RATE_WINDOW_MS, -2 * MCP_RATE_WINDOW_MS]) {
        setSystemTime(new Date(Date.now() + offset));
        expect(consumeMessages("other", 1, 3).allowed).toBe(true);
        expect(consumeMessages("clock", 1, 3).allowed).toBe(false);
        setSystemTime();
      }
    } finally {
      setSystemTime();
    }
  });

  test("consumes one token per message and reports retry-after", () => {
    const now = 1_000_000;
    expect(consumeMessages("key-a", 3, 4, now).allowed).toBe(true);
    expect(consumeMessages("key-a", 2, 4, now)).toEqual({ allowed: false, retryAfter: 60 });
    expect(consumeMessages("key-a", 1, 4, now).allowed).toBe(true);
    expect(consumeMessages("key-a", 1, 4, now + 60_000).allowed).toBe(true);
  });
});
