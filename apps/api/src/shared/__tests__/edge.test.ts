import { afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { appError, ERROR_CATALOG } from "@runelay/shared";
import { Hono } from "hono";
import { env } from "@/config/env";
import { LOGIN_LOCKOUT } from "@/shared/constants/edge.constants";
import { publicError } from "@/shared/http";
import { redactPath } from "@/shared/middlewares/access-log";
import { lockedFor, lockoutFor, recordLoginFailure, trackedLoginAccounts } from "@/shared/middlewares/login-lockout";
import { createSecurityHeaders, inlineScriptHashes } from "@/shared/middlewares/security-headers";
import { PASSWORD } from "../../../test/auth-helpers";
import { body, call, resetDatabase, signUp, type TestAccount } from "../../../test/helpers";

const original = { ...env };

afterEach(() => {
  Object.assign(env, original);
});

let account: TestAccount;

beforeAll(async () => {
  resetDatabase();
  account = await signUp("Edge");
});

const signIn = (email: string, password: string, headers: Record<string, string> = {}) =>
  call("/v1/auth/sign-in/email", { method: "POST", json: { email, password }, headers });

const uniqueIp = () => `172.16.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

const uniqueIpv6Prefix = () => `2001:db8:${Math.floor(Math.random() * 0xffff).toString(16)}:1`;

const formPost = (path: string, fields: Record<string, string>) =>
  call(path, {
    method: "POST",
    body: new URLSearchParams(fields).toString(),
    headers: { "content-type": "application/x-www-form-urlencoded" },
  });

describe("access log", () => {
  test("drops credentials that travel in the path", () => {
    expect(redactPath("/v1/invitations/abc123secret/accept")).toBe("/v1/invitations/:redacted/accept");
    expect(redactPath("/v1/google/files/payload.signature")).toBe("/v1/google/files/:redacted");
    expect(redactPath("/v1/cli/auth/poll-token-value")).toBe("/v1/cli/auth/:redacted");
    expect(redactPath("/v1/cli/auth/requests/ABCD-1234")).toBe("/v1/cli/auth/requests/:redacted");
    expect(redactPath("/v1/cli/auth/approve")).toBe("/v1/cli/auth/approve");
    expect(redactPath("/v1/memories/0123456789abcdef0123456789abcdef")).toBe("/v1/memories/:redacted");
    expect(redactPath("/v1/memories/minha-memoria")).toBe("/v1/memories/minha-memoria");
  });

  test("logs method, redacted path and status without the query string", async () => {
    const log = spyOn(console, "log").mockImplementation(() => {});
    try {
      await call("/v1/invitations/secret-token-value?token=leak");
      const line = String(log.mock.calls.at(-1)?.[0]);
      expect(line).toStartWith("GET /v1/invitations/:redacted ");
      expect(line).not.toContain("leak");
      expect(line).not.toContain("secret-token-value");
    } finally {
      log.mockRestore();
    }
  });
});

describe("security headers", () => {
  test("the panel and the api send a strict policy", async () => {
    for (const path of ["/some/page", "/v1/setup"]) {
      const { headers } = await call(path);
      const csp = headers.get("content-security-policy") ?? "";
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("object-src 'none'");
      expect(headers.get("x-content-type-options")).toBe("nosniff");
      expect(headers.get("x-frame-options")).toBe("DENY");
      expect(headers.get("referrer-policy")).toBe("no-referrer");
      expect(headers.get("strict-transport-security")).toBeNull();
    }
  });

  test("hashes inline scripts of the built index", () => {
    const html = '<script>a()</script><script type="module" src="/x.js"></script><script> </script>';
    const hashes = inlineScriptHashes(html);
    expect(hashes).toHaveLength(1);
    expect(hashes[0]).toMatch(/^'sha256-[A-Za-z0-9+/=]+'$/);
  });

  test("adds HSTS only when the public url is https", async () => {
    env.PUBLIC_URL = "https://runelay.example.com";
    const response = await new Hono()
      .use(createSecurityHeaders())
      .get("/", (c) => c.text("ok"))
      .request("/");
    expect(response.headers.get("strict-transport-security")).toContain("max-age=");
  });
});

describe("internal errors", () => {
  test("clients get the catalog message and the server logs the detail", () => {
    const logged = spyOn(console, "error").mockImplementation(() => {});
    try {
      const leaked = appError("STORAGE_FAILED", "UNIQUE constraint failed: memories.slug");
      expect(publicError(leaked).message).toBe(ERROR_CATALOG.STORAGE_FAILED.message);
      expect(logged).toHaveBeenCalledWith("[STORAGE_FAILED] UNIQUE constraint failed: memories.slug");
      expect(publicError(appError("STORAGE_FAILED")).message).toBe(ERROR_CATALOG.STORAGE_FAILED.message);
      expect(logged).toHaveBeenCalledTimes(1);
      const domain = appError("OAUTH_FAILED", "O provedor recusou o código.");
      expect(publicError(domain)).toBe(domain);
    } finally {
      logged.mockRestore();
    }
  });
});

describe("body limit", () => {
  test("rejects bodies above the default limit before parsing", async () => {
    env.RUNELAY_BODY_LIMIT_BYTES = 2048;
    const response = await call("/v1/memories", {
      method: "POST",
      cookie: account.cookie,
      json: { slug: "big", name: "big", body: "x".repeat(4096) },
    });
    expect(response.status).toBe(413);
    expect((await body(response)).error?.code).toBe("PAYLOAD_TOO_LARGE");
  });

  test("import routes use the larger limit", async () => {
    env.RUNELAY_BODY_LIMIT_BYTES = 2048;
    const memories = [{ slug: "imported", name: "imported", description: "", type: "project", body: "y".repeat(4096) }];
    const accepted = await call("/v1/memories/import", { method: "POST", cookie: account.cookie, json: { memories } });
    expect(accepted.status).toBe(200);
    env.RUNELAY_IMPORT_BODY_LIMIT_BYTES = 2048;
    const rejected = await call("/v1/memories/import", { method: "POST", cookie: account.cookie, json: { memories } });
    expect(rejected.status).toBe(413);
  });

  test("streamed bodies without content-length are measured too", async () => {
    env.RUNELAY_BODY_LIMIT_BYTES = 2048;
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(JSON.stringify({ email: "x".repeat(4096) })));
        controller.close();
      },
    });
    const response = await call("/v1/auth/sign-in/email", {
      method: "POST",
      body: stream,
      headers: { "content-type": "application/json", "transfer-encoding": "chunked" },
    });
    expect(response.status).toBe(413);
  });
});

describe("rate limits", () => {
  test("credential endpoints are limited per trusted client ip", async () => {
    env.RUNELAY_AUTH_RATE_LIMIT_PER_MINUTE = 2;
    const ip = uniqueIp();
    for (let index = 0; index < 2; index += 1) {
      expect((await signIn("nobody@runelay.test", "wrong-password", { "x-forwarded-for": ip })).status).toBe(401);
    }
    const blocked = await signIn("nobody@runelay.test", "wrong-password", { "x-forwarded-for": ip });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await blocked.json()).toMatchObject({ code: "RATE_LIMITED" });
    const other = await signIn("nobody@runelay.test", "wrong-password", { "x-forwarded-for": uniqueIp() });
    expect(other.status).toBe(401);
  });

  test("ipv6 clients in the same /64 share one bucket", async () => {
    env.RUNELAY_AUTH_RATE_LIMIT_PER_MINUTE = 2;
    const prefix = uniqueIpv6Prefix();
    expect((await signIn("ipv6-a@runelay.test", "wrong-password", { "x-forwarded-for": `${prefix}::1` })).status).toBe(
      401,
    );
    expect(
      (await signIn("ipv6-b@runelay.test", "wrong-password", { "x-forwarded-for": `${prefix}:0:0:0:2` })).status,
    ).toBe(401);
    const blocked = await signIn("ipv6-c@runelay.test", "wrong-password", { "x-forwarded-for": `${prefix}:ffff::3` });
    expect(blocked.status).toBe(429);
    const other = await signIn("ipv6-d@runelay.test", "wrong-password", {
      "x-forwarded-for": `${uniqueIpv6Prefix()}::1`,
    });
    expect(other.status).toBe(401);
  });

  test("public routes are limited per ip", async () => {
    env.RUNELAY_IP_RATE_LIMIT_PER_MINUTE = 1;
    const ip = uniqueIp();
    expect((await call("/v1/setup", { headers: { "x-forwarded-for": ip } })).status).toBe(200);
    const blocked = await call("/v1/setup", { headers: { "x-forwarded-for": ip } });
    expect(blocked.status).toBe(429);
    expect((await body(blocked)).error?.code).toBe("RATE_LIMITED");
  });

  test("session requests are limited per user and per organization", async () => {
    const user = await signUp("Limited");
    env.RUNELAY_RATE_LIMIT_PER_MINUTE = 2;
    expect((await call("/v1/memories", { cookie: user.cookie })).status).toBe(200);
    expect((await call("/v1/me", { cookie: user.cookie })).status).toBe(200);
    const blocked = await call("/v1/memories", { cookie: user.cookie });
    expect(blocked.status).toBe(429);
    expect((await body(blocked)).error?.code).toBe("RATE_LIMITED");
    const other = await signUp("Org Limited");
    Object.assign(env, original);
    env.RUNELAY_ORG_RATE_LIMIT_PER_MINUTE = 1;
    expect((await call("/v1/memories", { cookie: other.cookie })).status).toBe(200);
    expect((await call("/v1/memories", { cookie: other.cookie })).status).toBe(429);
  });
});

describe("login lockout", () => {
  test("locks an account after repeated failures, from any address", async () => {
    const user = await signUp("Locked");
    for (let index = 0; index < env.RUNELAY_LOGIN_MAX_FAILURES; index += 1) {
      expect((await signIn(user.email, "wrong-password")).status).toBe(401);
    }
    const locked = await signIn(user.email.toUpperCase(), PASSWORD);
    expect(locked.status).toBe(429);
    expect(await locked.json()).toMatchObject({ code: "LOGIN_LOCKED" });
    expect(Number(locked.headers.get("retry-after"))).toBe(LOGIN_LOCKOUT.baseMs / 1000);
  });

  test("a successful login clears the failures", async () => {
    const user = await signUp("Recovered");
    for (let index = 0; index < env.RUNELAY_LOGIN_MAX_FAILURES - 1; index += 1) {
      await signIn(user.email, "wrong-password");
    }
    expect((await signIn(user.email, PASSWORD)).status).toBe(200);
    expect((await signIn(user.email, "wrong-password")).status).toBe(401);
    expect((await signIn(user.email, PASSWORD)).status).toBe(200);
  });

  test("sign-in requests the lockout cannot read are rejected", async () => {
    const response = await call("/v1/auth/sign-in/email", { method: "POST", json: { password: "x" } });
    expect(response.status).toBe(400);
    const malformed = await call("/v1/auth/sign-in/email", {
      method: "POST",
      body: "{not json",
      headers: { "content-type": "application/json" },
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ code: "INVALID_INPUT" });
  });

  test("credential routes only accept json", async () => {
    const user = await signUp("Form");
    const signedIn = await formPost("/v1/auth/sign-in/email", { email: user.email, password: PASSWORD });
    expect(signedIn.status).toBe(415);
    expect(await signedIn.json()).toMatchObject({ code: "INVALID_INPUT" });
    expect(signedIn.headers.getSetCookie()).toHaveLength(0);
    const signedUp = await formPost("/v1/auth/sign-up/email", {
      email: "form@runelay.test",
      password: PASSWORD,
      name: "x",
    });
    expect(signedUp.status).toBe(415);
    const multipart = new FormData();
    multipart.set("email", user.email);
    multipart.set("password", PASSWORD);
    expect((await call("/v1/auth/sign-in/email", { method: "POST", body: multipart })).status).toBe(415);
  });

  test("form-encoded attempts cannot get around a locked account", async () => {
    const user = await signUp("Form Locked");
    for (let index = 0; index < env.RUNELAY_LOGIN_MAX_FAILURES; index += 1) {
      expect((await signIn(user.email, "wrong-password")).status).toBe(401);
    }
    expect((await signIn(user.email, PASSWORD)).status).toBe(429);
    expect((await formPost("/v1/auth/sign-in/email", { email: user.email, password: PASSWORD })).status).toBe(415);
  });

  test("parallel attempts on one account are capped", async () => {
    const user = await signUp("Parallel");
    const responses = await Promise.all(
      Array.from({ length: env.RUNELAY_LOGIN_MAX_FAILURES * 2 }, () => signIn(user.email, "wrong-password")),
    );
    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(LOGIN_LOCKOUT.maxInFlight);
    expect(statuses.filter((status) => status === 429)).toHaveLength(statuses.length - LOGIN_LOCKOUT.maxInFlight);
    const rejected = responses.find((response) => response.status === 429);
    expect(await rejected?.json()).toMatchObject({ code: "LOGIN_LOCKED" });
    expect((await signIn(user.email, PASSWORD)).status).toBe(200);
  });

  test("backs off exponentially up to a cap and forgets old failures", () => {
    const max = env.RUNELAY_LOGIN_MAX_FAILURES;
    expect(lockoutFor(max - 1)).toBe(0);
    expect(lockoutFor(max)).toBe(LOGIN_LOCKOUT.baseMs);
    expect(lockoutFor(max + 1)).toBe(LOGIN_LOCKOUT.baseMs * 2);
    expect(lockoutFor(max + 20)).toBe(LOGIN_LOCKOUT.maxMs);
    const start = Date.now() + 60 * 60_000;
    for (let index = 0; index < max; index += 1) recordLoginFailure("backoff@runelay.test", start);
    expect(lockedFor("backoff@runelay.test", start)).toBe(LOGIN_LOCKOUT.baseMs / 1000);
    recordLoginFailure("backoff@runelay.test", start + LOGIN_LOCKOUT.baseMs);
    expect(lockedFor("backoff@runelay.test", start + LOGIN_LOCKOUT.baseMs)).toBe((LOGIN_LOCKOUT.baseMs * 2) / 1000);
    const later = start + LOGIN_LOCKOUT.failureWindowMs + LOGIN_LOCKOUT.maxMs;
    expect(lockedFor("backoff@runelay.test", later)).toBe(0);
    expect(trackedLoginAccounts()).toBe(0);
    recordLoginFailure("backoff@runelay.test", later);
    expect(lockedFor("backoff@runelay.test", later)).toBe(0);
  });

  test("caps the number of tracked accounts", () => {
    const start = Date.now() + 2 * 60 * 60_000;
    for (let index = 0; index <= LOGIN_LOCKOUT.maxAccounts; index += 1) recordLoginFailure(`flood-${index}`, start);
    lockedFor("flood-0", start);
    expect(trackedLoginAccounts()).toBeLessThanOrEqual(LOGIN_LOCKOUT.maxAccounts);
    lockedFor("flood-0", start + LOGIN_LOCKOUT.failureWindowMs);
    expect(trackedLoginAccounts()).toBe(0);
  });
});
