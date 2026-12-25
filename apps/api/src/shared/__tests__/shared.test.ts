import { afterEach, describe, expect, test } from "bun:test";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import type { Context } from "hono";
import { env } from "@/config/env";
import { deriveKey, seal, unseal } from "@/shared/crypto";
import { clientIp, rateLimitIp } from "@/shared/utils/client-ip";
import { toFtsQuery } from "@/shared/utils/fts-query";
import { pageOf } from "@/shared/utils/page";

describe("crypto", () => {
  const context = { table: "sources.oauth", row: "github", organizationId: "org-a" };

  const legacySeal = (value: unknown, secret = env.RUNELAY_SECRET) => {
    const key = createHash("sha256").update(`runeley:sources:${secret}`).digest();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
  };

  afterEach(() => {
    env.RUNELAY_SECRET_PREVIOUS = undefined;
  });

  test("seal and unseal round trip a value with a versioned prefix", () => {
    const token = "plain-token-that-must-stay-hidden";
    const sealed = seal({ token, n: 1 }, context);
    expect(sealed.startsWith("v2:")).toBe(true);
    expect(sealed).not.toContain(token);
    expect(Buffer.from(sealed.slice(3), "base64").includes(token)).toBe(false);
    expect(unseal<{ token: string; n: number }>(sealed, context).data).toEqual({ token, n: 1 });
  });

  test("sealing twice yields different blobs", () => {
    expect(seal("same", context)).not.toBe(seal("same", context));
  });

  test("a blob only opens for the table, row and organization it was sealed for", () => {
    const sealed = seal("secret", context);
    expect(unseal(sealed, { ...context, organizationId: "org-b" }).error?.code).toBe("STORAGE_FAILED");
    expect(unseal(sealed, { ...context, row: "linear" }).error?.code).toBe("STORAGE_FAILED");
    expect(unseal(sealed, { ...context, table: "sources.config" }).error?.code).toBe("STORAGE_FAILED");
  });

  test("unseal fails on tampered input", () => {
    const sealed = Buffer.from(seal("value", context).slice(3), "base64");
    sealed[sealed.length - 1] = (sealed[sealed.length - 1] ?? 0) ^ 1;
    expect(unseal(`v2:${sealed.toString("base64")}`, context).error?.code).toBe("STORAGE_FAILED");
    expect(unseal("short", context).error?.code).toBe("STORAGE_FAILED");
  });

  test("still opens blobs sealed in the legacy format", () => {
    expect(unseal<{ token: string }>(legacySeal({ token: "old" }), context).data).toEqual({ token: "old" });
  });

  test("opens blobs sealed with the previous secret during a rotation", () => {
    const previous = "previous-secret-0123456789abcdef0123456789";
    const legacy = legacySeal("rotated", previous);
    expect(unseal(legacy, context).error?.code).toBe("STORAGE_FAILED");
    env.RUNELAY_SECRET_PREVIOUS = previous;
    expect(unseal<string>(legacy, context).data).toBe("rotated");
    const current = seal("current", context);
    expect(unseal<string>(current, context).data).toBe("current");
  });

  test("derives distinct keys per purpose that differ from the raw secret", () => {
    const sealKey = deriveKey("seal:v2");
    expect(sealKey).toHaveLength(32);
    expect(sealKey.equals(deriveKey("google-drive-link"))).toBe(false);
    expect(sealKey.equals(deriveKey("seal:v2"))).toBe(true);
    expect(sealKey.equals(Buffer.from(env.RUNELAY_SECRET).subarray(0, 32))).toBe(false);
    expect(sealKey.equals(createHash("sha256").update(env.RUNELAY_SECRET).digest())).toBe(false);
  });
});

describe("clientIp", () => {
  const original = env.RUNELAY_TRUSTED_PROXY;

  afterEach(() => {
    env.RUNELAY_TRUSTED_PROXY = original;
  });

  const contextOf = (headers: Record<string, string>, socket: string | null = "9.9.9.9") =>
    ({
      env: { requestIP: () => (socket ? { address: socket } : null) },
      req: {
        raw: new Request("http://x", { headers }),
        header: (name: string) => new Headers(headers).get(name) ?? undefined,
      },
    }) as unknown as Context;

  const spoofed = { "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2, 3.3.3.3", "x-real-ip": "4.4.4.4" };

  test("ignores forwarding headers without a trusted proxy and uses the socket", () => {
    env.RUNELAY_TRUSTED_PROXY = 0;
    expect(clientIp(contextOf(spoofed))).toBe("9.9.9.9");
    expect(clientIp(contextOf(spoofed, null))).toBeNull();
    expect(clientIp({ env: undefined, req: { raw: new Request("http://x") } } as unknown as Context)).toBeNull();
  });

  test("trusts cf-connecting-ip only behind cloudflare", () => {
    env.RUNELAY_TRUSTED_PROXY = "cloudflare";
    expect(clientIp(contextOf(spoofed))).toBe("1.1.1.1");
    expect(clientIp(contextOf({ "x-forwarded-for": "2.2.2.2" }))).toBe("9.9.9.9");
  });

  test("takes the entry the trusted hops appended to x-forwarded-for", () => {
    env.RUNELAY_TRUSTED_PROXY = 1;
    expect(clientIp(contextOf(spoofed))).toBe("3.3.3.3");
    env.RUNELAY_TRUSTED_PROXY = 2;
    expect(clientIp(contextOf(spoofed))).toBe("2.2.2.2");
    env.RUNELAY_TRUSTED_PROXY = 3;
    expect(clientIp(contextOf(spoofed))).toBe("9.9.9.9");
  });

  test("buckets ipv6 clients by their /64 and keeps ipv4 as is", () => {
    expect(rateLimitIp("203.0.113.7")).toBe("203.0.113.7");
    expect(rateLimitIp("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(rateLimitIp("::ffff:cb00:7107")).toBe("203.0.113.7");
    const bucket = rateLimitIp("2001:db8:abcd:12::1");
    expect(bucket).toBe("2001:db8:abcd:12::/64");
    expect(rateLimitIp("2001:DB8:ABCD:0012:ffff:ffff:ffff:ffff")).toBe(bucket);
    expect(rateLimitIp("2001:db8:abcd:12:0:0:0:2%eth0")).toBe(bucket);
    expect(rateLimitIp("2001:db8:abcd:13::1")).not.toBe(bucket);
    expect(rateLimitIp("2001:db8::")).toBe("2001:db8:0:0::/64");
  });
});

describe("toFtsQuery", () => {
  test("quotes tokens as prefixes joined by the operator", () => {
    expect(toFtsQuery("olá mundo-novo", "AND")).toBe('"olá"* AND "mundo"* AND "novo"*');
    expect(toFtsQuery("a b", "OR")).toBe('"a"* OR "b"*');
  });

  test("returns null without tokens", () => {
    expect(toFtsQuery("  -- !! ", "AND")).toBeNull();
  });
});

describe("pageOf", () => {
  test("computes the next cursor", () => {
    expect(pageOf([1, 2], 5, 0)).toEqual({ items: [1, 2], total: 5, nextCursor: 2 });
    expect(pageOf([5], 5, 4)).toEqual({ items: [5], total: 5, nextCursor: null });
  });
});
