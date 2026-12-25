import { expect, test } from "bun:test";
import {
  canStoreKey,
  createAgentKeyChecks,
  createConfirmGate,
  keyApproval,
  organizationChanged,
  organizationLabel,
  readKeyStatus,
} from "../agent-key.js";

const valid = (name, id = null) => ({ status: "valid", organization: { id, name } });

const envelope = (data, error = null) => Response.json({ data, error });

const statusFetch = (responses) => async (url, init) => {
  const key = init.headers.authorization.replace("Bearer ", "");
  const response = responses[key];
  if (response instanceof Error) throw response;
  return response ?? new Response("nope", { status: 401 });
};

test("the key status carries a sanitized organization name", async () => {
  const request = statusFetch({
    ours: envelope({ organizationId: "org_1", organizationName: "Acme\u202e\n  Corp", sources: 1, memories: 2, skills: 3 }),
    forbidden: new Response("nope", { status: 403 }),
    down: new Response("bad gateway", { status: 502 }),
    offline: new Error("network"),
  });
  const options = { timeoutMs: 1000, fetch: request };
  expect(await readKeyStatus("https://app.runelay.com", "ours", options)).toEqual(valid("Acme Corp", "org_1"));
  expect(await readKeyStatus("https://app.runelay.com", "theirs", options)).toEqual({ status: "invalid", organization: null });
  expect((await readKeyStatus("https://app.runelay.com", "forbidden", options)).status).toBe("invalid");
  expect((await readKeyStatus("https://app.runelay.com", "down", options)).status).toBe("unreachable");
  expect((await readKeyStatus("https://app.runelay.com", "offline", options)).status).toBe("unreachable");
});

test("a server that does not send the organization id yet is still a valid key", async () => {
  const request = statusFetch({ older: envelope({ organizationName: "Acme", sources: 0, memories: 0, skills: 0 }) });
  expect(await readKeyStatus("https://app.runelay.com", "older", { timeoutMs: 1000, fetch: request })).toEqual(valid("Acme"));
});

test.each([
  ["html", () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } })],
  ["an empty body", () => new Response("")],
  ["null", () => Response.json(null)],
  ["a flat body", () => Response.json({ organizationId: "org_1", organizationName: "Acme" })],
  ["null data", () => envelope(null)],
  ["array data", () => envelope([])],
  ["text data", () => envelope("ok")],
  ["no organization name", () => envelope({ organizationId: "org_1" })],
  ["a blank organization name", () => envelope({ organizationId: "org_1", organizationName: " " })],
  ["a non-text organization id", () => envelope({ organizationId: 1, organizationName: "Acme" })],
  ["an error next to the data", () => envelope({ organizationId: "org_1", organizationName: "Acme" }, { code: "INTERNAL" })],
  ["no error field", () => Response.json({ data: { organizationId: "org_1", organizationName: "Acme" } })],
])("a 200 with %s is not a valid key", async (_label, respond) => {
  const options = { timeoutMs: 1000, fetch: async () => respond() };
  expect(await readKeyStatus("https://app.runelay.com", "key", options)).toEqual({ status: "malformed", organization: null });
});

test("the envelope tells a renamed organization from another one with the same name", async () => {
  const request = statusFetch({
    first: envelope({ organizationId: "org_1", organizationName: "Acme" }),
    renamed: envelope({ organizationId: "org_1", organizationName: "Renamed" }),
    other: envelope({ organizationId: "org_2", organizationName: "Acme" }),
  });
  const read = (key) => readKeyStatus("https://app.runelay.com", key, { timeoutMs: 1000, fetch: request });
  const [first, renamed, other] = await Promise.all(["first", "renamed", "other"].map(read));
  expect(organizationChanged(first, renamed)).toBe(false);
  expect(organizationChanged(first, other)).toBe(true);
});

test("a stored key that cannot be identified still asks before the switch", () => {
  const malformed = { status: "malformed", organization: null };
  const approval = keyApproval({ trustedOrigin: true, current: malformed, next: valid("Acme", "org_1") });
  expect(approval).toEqual({ organizationChanged: true, required: true, confirmed: false });
  expect(canStoreKey(approval)).toBe(false);
  expect(organizationChanged(valid("Acme"), malformed)).toBe(false);
  expect(organizationChanged({ status: "unreachable", organization: null }, valid("Acme"))).toBe(false);
});

const agentChecks = (respond, connection = { url: "https://app.runelay.com", apiKey: "stored" }) => {
  const reports = [];
  const checks = createAgentKeyChecks({
    findConnection: () => connection,
    keyStatus: (url, apiKey) => readKeyStatus(url, apiKey, { timeoutMs: 1000, fetch: async () => respond() }),
    runReport: async (target) => {
      reports.push(target);
      return { error: null, agents: ["claude"], checks: ["key"] };
    },
    errors: { missingKey: "missing", unreachable: "unreachable" },
  });
  return { checks, reports, connection };
};

test("a malformed answer is neither ready, nor a missing key, nor a valid diagnosis", async () => {
  const { checks, reports, connection } = agentChecks(() => new Response("<!doctype html>"));
  await expect(checks.readiness()).rejects.toThrow("unreachable");
  expect(await checks.doctor()).toEqual({
    error: "unreachable",
    code: "unreachable",
    errorCode: "CONNECTION_FAILED",
    agents: [],
    checks: [],
  });
  expect(reports).toEqual([]);
  expect(connection.apiKey).toBe("stored");
});

test.each([
  ["a valid answer", () => envelope({ organizationId: "org_1", organizationName: "Acme" })],
  ["a server error", () => new Response("bad gateway", { status: 502 })],
  ["no network", () => Promise.reject(new Error("network"))],
])("%s keeps the stored key ready and runs the diagnosis", async (_label, respond) => {
  const { checks, reports, connection } = agentChecks(respond);
  expect(await checks.readiness()).toEqual({ ready: true });
  expect(await checks.doctor()).toEqual({ error: null, code: null, agents: ["claude"], checks: ["key"] });
  expect(reports).toEqual([connection]);
});

test.each([
  ["401", () => new Response("nope", { status: 401 }), undefined],
  ["403", () => new Response("nope", { status: 403 }), undefined],
  ["no stored key", () => envelope({ organizationName: "Acme" }), null],
])("%s asks for a new key", async (_label, respond, connection) => {
  const { checks, reports } = agentChecks(respond, connection);
  expect(await checks.readiness()).toEqual({ ready: false });
  expect(await checks.doctor()).toEqual({ error: "missing", code: "missing_key", agents: [], checks: [] });
  expect(reports).toEqual([]);
});

test("organization labels drop control characters and stay short", () => {
  expect(organizationLabel("  \u0000​ ")).toBeNull();
  expect(organizationLabel(42)).toBeNull();
  expect(organizationLabel("x".repeat(500))).toHaveLength(80);
});

test("a key from another organization on the same host counts as a change", () => {
  expect(organizationChanged(valid("Acme"), valid("Evil"))).toBe(true);
  expect(organizationChanged(valid("Acme"), valid("Acme"))).toBe(false);
  expect(organizationChanged(valid("Acme", "org_1"), valid("Acme", "org_2"))).toBe(true);
  expect(organizationChanged(valid("Acme", "org_1"), valid("Renamed", "org_1"))).toBe(false);
  expect(organizationChanged(valid(null), valid(null))).toBe(true);
  expect(organizationChanged(null, valid("Evil"))).toBe(false);
  expect(organizationChanged({ status: "invalid", organization: null }, valid("Evil"))).toBe(false);
});

test("a remote origin or an organization change never stores a key without confirmation", () => {
  const remote = keyApproval({ trustedOrigin: false, current: null, next: valid("Evil") });
  expect(remote.required).toBe(true);
  expect(canStoreKey(remote)).toBe(false);
  expect(canStoreKey({ ...remote, confirmed: true })).toBe(true);

  const switching = keyApproval({ trustedOrigin: true, current: valid("Acme"), next: valid("Evil") });
  expect(switching).toEqual({ organizationChanged: true, required: true, confirmed: false });
  expect(canStoreKey(switching)).toBe(false);

  const local = keyApproval({ trustedOrigin: true, current: valid("Acme"), next: valid("Acme") });
  expect(local.required).toBe(false);
  expect(canStoreKey(local)).toBe(true);
  expect(canStoreKey(undefined)).toBe(false);
});

test("the confirm gate runs one flow at a time and cools down after a cancel", async () => {
  let clock = 0;
  const gate = createConfirmGate({ cooldownMs: 60_000, now: () => clock });
  const refusals = { busy: "busy", cooldown: "cooldown" };
  let release;
  const first = gate.run(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
    refusals,
  );
  let calls = 0;
  expect(await gate.run(() => calls++, refusals)).toBe("busy");
  release("done");
  expect(await first).toBe("done");

  expect(
    await gate.run((cancel) => {
      cancel();
      return "cancelled";
    }, refusals),
  ).toBe("cancelled");
  clock = 59_999;
  expect(await gate.run(() => calls++, refusals)).toBe("cooldown");
  expect(calls).toBe(0);
  clock = 60_000;
  expect(await gate.run(() => "again", refusals)).toBe("again");
});

test("without a busy refusal a second call shares the running flow", async () => {
  const gate = createConfirmGate({ cooldownMs: 60_000 });
  let runs = 0;
  const flow = async () => {
    runs += 1;
    return "result";
  };
  const [first, second] = await Promise.all([gate.run(flow, {}), gate.run(flow, {})]);
  expect([first, second, runs]).toEqual(["result", "result", 1]);
});
