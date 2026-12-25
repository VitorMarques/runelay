import { expect, test } from "bun:test";
import {
  chooserFocus,
  chooserOptions,
  listedServers,
  planChoice,
  RECONNECT_DELAYS_MS,
  reconnectDelay,
  waitForHealth,
} from "../server-choice.js";
import { parseServerUrl, URL_ERRORS } from "../server-url.js";

const errors = { invalidRequest: "invalid", notFound: "not found" };
const servers = [
  { id: "local", name: "Este computador", kind: "local" },
  { id: "vps", name: "vps.acme.com", kind: "remote", url: "https://vps.acme.com" },
];
const plan = (input, mode = "add") => planChoice(input, { mode, servers, parse: parseServerUrl, errors });

test("only the first run offers the local server and hides cancel", () => {
  expect(chooserOptions("setup")).toEqual({ local: true, servers: false, cancel: false });
  expect(chooserOptions("add")).toEqual({ local: false, servers: false, cancel: true });
  expect(chooserOptions("switch")).toEqual({ local: false, servers: true, cancel: true });
  expect(chooserOptions("whatever")).toEqual(chooserOptions("setup"));
});

test("focus is limited to the remote cards", () => {
  expect(chooserFocus("cloud")).toBe("cloud");
  expect(chooserFocus("remote")).toBe("remote");
  expect(chooserFocus("local")).toBeNull();
  expect(chooserFocus(undefined)).toBeNull();
});

test("the server list leaves out the active server and shows hosts", () => {
  expect(listedServers(servers, "vps")).toEqual([{ id: "local", name: "Este computador", kind: "local", host: null }]);
  expect(listedServers(servers, "local")).toEqual([{ id: "vps", name: "vps.acme.com", kind: "remote", host: "vps.acme.com" }]);
});

test("a new remote address is added and a known one just switches", () => {
  expect(plan({ mode: "remote", url: "https://acme.runelay.cloud/" })).toEqual({ kind: "add", url: "https://acme.runelay.cloud" });
  expect(plan({ mode: "remote", url: "https://vps.acme.com/" })).toEqual({ kind: "switch", id: "vps" });
});

test("bad addresses come back with the url error", () => {
  expect(plan({ mode: "remote", url: "http://acme.runelay.cloud" })).toEqual({ error: URL_ERRORS.insecureUrl });
  expect(plan({ mode: "remote", url: "" })).toEqual({ error: "invalid" });
  expect(plan({ mode: "remote", url: "x".repeat(5000) })).toEqual({ error: "invalid" });
  expect(plan({ mode: "remote", url: "https://a.com", extra: 1 })).toEqual({ error: "invalid" });
});

test("the local option is refused outside the first run", () => {
  expect(plan({ mode: "local" })).toEqual({ error: "invalid" });
  expect(plan({ mode: "local" }, "switch")).toEqual({ error: "invalid" });
  expect(plan(null)).toEqual({ error: "invalid" });
  expect(plan([])).toEqual({ error: "invalid" });
});

test("picking an existing server only works in switch mode", () => {
  expect(plan({ mode: "server", id: "local" }, "switch")).toEqual({ kind: "switch", id: "local" });
  expect(plan({ mode: "server", id: "gone" }, "switch")).toEqual({ error: "not found" });
  expect(plan({ mode: "server", id: "local" }, "add")).toEqual({ error: "invalid" });
  expect(plan({ mode: "server", id: 1 }, "switch")).toEqual({ error: "invalid" });
});

test("reconnect waits with backoff for about fifteen seconds before asking", () => {
  const total = RECONNECT_DELAYS_MS.reduce((sum, delay) => sum + delay, 0);
  expect(total).toBe(15_000);
  expect(RECONNECT_DELAYS_MS.every((delay, index) => index === 0 || delay > RECONNECT_DELAYS_MS[index - 1])).toBe(true);
  expect(reconnectDelay(0)).toBe(1_000);
  expect(reconnectDelay(RECONNECT_DELAYS_MS.length)).toBeNull();
});

test("the reconnect probe waits for a real health answer and stops when cancelled", async () => {
  const answers = [new Response("ok", { status: 502 }), new Response("<html>login</html>"), new Response("ok")];
  let open = 0;
  let overlap = 0;
  let requests = 0;
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async () => {
      open += 1;
      overlap = Math.max(overlap, open);
      await Bun.sleep(20);
      open -= 1;
      return answers[requests++] ?? new Response("down", { status: 503 });
    },
  });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    expect(await waitForHealth(base, new AbortController().signal)).toBe(true);
    expect(requests).toBe(3);
    expect(overlap).toBe(1);

    const cancelled = new AbortController();
    const pending = waitForHealth(base, cancelled.signal);
    cancelled.abort();
    expect(await pending).toBe(false);
    expect(requests).toBe(3);
  } finally {
    server.stop(true);
  }
});
