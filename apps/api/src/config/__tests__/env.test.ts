import { expect, test } from "bun:test";
import { parseEnv } from "node:util";
import { serverEnvSchema } from "@/config/env.schema";

const base = { RUNELAY_SECRET: "x".repeat(32) };

test("defaults keep self-hosted behavior and trust only the socket", () => {
  const env = serverEnvSchema.parse(base);
  expect(env.RUNELAY_TRUSTED_PROXY).toBe(0);
  expect(env.RUNELAY_QUOTAS).toBe(false);
  expect(env.RUNELAY_BODY_LIMIT_BYTES).toBe(1024 * 1024);
  expect(env.RUNELAY_IDLE_TIMEOUT_SECONDS).toBe(120);
});

test("parses the trusted proxy setting", () => {
  expect(serverEnvSchema.parse({ ...base, RUNELAY_TRUSTED_PROXY: "cloudflare" }).RUNELAY_TRUSTED_PROXY).toBe(
    "cloudflare",
  );
  expect(serverEnvSchema.parse({ ...base, RUNELAY_TRUSTED_PROXY: "2" }).RUNELAY_TRUSTED_PROXY).toBe(2);
  expect(serverEnvSchema.safeParse({ ...base, RUNELAY_TRUSTED_PROXY: "nginx" }).success).toBe(false);
});

test("cloud mode forces the hardened settings", () => {
  const env = serverEnvSchema.parse({
    ...base,
    RUNELAY_CLOUD_MODE: "true",
    RUNELAY_ENABLE_STDIO: "true",
    ALLOW_SIGNUP: "true",
    RUNELAY_TRUSTED_PROXY: "1",
  });
  expect(env).toMatchObject({
    RUNELAY_ENABLE_STDIO: false,
    ALLOW_SIGNUP: false,
    RUNELAY_TRUSTED_PROXY: "cloudflare",
    RUNELAY_QUOTAS: true,
  });
});

test("telemetry is on by default and turns off through RUNELAY_TELEMETRY or DO_NOT_TRACK", () => {
  const defaults = serverEnvSchema.parse(base);
  expect(defaults).toMatchObject({
    RUNELAY_TELEMETRY: true,
    RUNELAY_TELEMETRY_URL: "https://runelay.cloud/v1/telemetry/ping",
    DO_NOT_TRACK: false,
    RUNELAY_DOCKER: false,
  });
  expect(serverEnvSchema.parse({ ...base, RUNELAY_TELEMETRY: "0" }).RUNELAY_TELEMETRY).toBe(false);
  expect(serverEnvSchema.parse({ ...base, RUNELAY_TELEMETRY: "false" }).RUNELAY_TELEMETRY).toBe(false);
  expect(serverEnvSchema.parse({ ...base, DO_NOT_TRACK: "1" }).DO_NOT_TRACK).toBe(true);
  expect(serverEnvSchema.parse({ ...base, DO_NOT_TRACK: "0" }).DO_NOT_TRACK).toBe(false);
  const custom = serverEnvSchema.parse({ ...base, RUNELAY_TELEMETRY_URL: "http://localhost:9000/ping" });
  expect(custom.RUNELAY_TELEMETRY_URL).toBe("http://localhost:9000/ping");
});

test("the env template is valid once the required secret is filled", async () => {
  const template = parseEnv(await Bun.file(new URL("../../../../../.env.example", import.meta.url)).text());
  const env = serverEnvSchema.parse({ ...template, ...base });
  expect(env.RUNELAY_SETUP_TOKEN).toBeUndefined();
  expect(env.RUNELAY_UPDATER_TOKEN).toBeUndefined();
  expect(env.ALLOW_SIGNUP).toBe(false);
  expect(serverEnvSchema.safeParse(template).success).toBe(false);
});

test("blank or short tokens stay invalid", () => {
  for (const token of ["", "short"]) {
    expect(serverEnvSchema.safeParse({ ...base, RUNELAY_SETUP_TOKEN: token }).success).toBe(false);
    expect(serverEnvSchema.safeParse({ ...base, RUNELAY_UPDATER_TOKEN: token }).success).toBe(false);
  }
});
