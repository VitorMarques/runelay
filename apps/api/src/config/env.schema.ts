import { z } from "zod";

const flag = z
  .enum(["true", "false", "1", "0"])
  .default("false")
  .transform((value) => value === "true" || value === "1");

const bytes = (fallback: number) => z.coerce.number().int().min(1024).default(fallback);

const perMinute = (fallback: number) => z.coerce.number().int().min(1).default(fallback);

const flagOn = z
  .enum(["true", "false", "1", "0"])
  .default("true")
  .transform((value) => value === "true" || value === "1");

const doNotTrack = z
  .string()
  .optional()
  .transform((value) => {
    const normalized = value?.trim().toLowerCase() ?? "";
    return normalized !== "" && normalized !== "0" && normalized !== "false";
  });

const trustedProxy = z
  .string()
  .trim()
  .regex(/^(|cloudflare|\d+)$/, "RUNELAY_TRUSTED_PROXY aceita vazio, cloudflare ou um número de proxies")
  .default("")
  .transform((value): TrustedProxy => (value === "cloudflare" ? "cloudflare" : Number(value)));

export type TrustedProxy = "cloudflare" | number;

const CLOUD_MODE_OVERRIDES = {
  RUNELAY_ENABLE_STDIO: false,
  ALLOW_SIGNUP: false,
  RUNELAY_TRUSTED_PROXY: "cloudflare",
  RUNELAY_QUOTAS: true,
} as const;

const baseEnvSchema = z.object({
  PUBLIC_URL: z
    .url()
    .default("http://localhost:4312")
    .transform((url) => url.replace(/\/$/, "")),
  RUNELAY_SECRET: z.string().min(32, "RUNELAY_SECRET precisa de 32+ caracteres"),
  RUNELAY_SECRET_PREVIOUS: z.string().min(32, "RUNELAY_SECRET_PREVIOUS precisa de 32+ caracteres").optional(),
  RUNELAY_CLOUD_MODE: flag,
  RUNELAY_TRUSTED_PROXY: trustedProxy,
  RUNELAY_DATA: z.string().default("./data"),
  ALLOW_SIGNUP: flag,
  RUNELAY_ENABLE_EXECUTE: flagOn,
  RUNELAY_ENABLE_STDIO: flag,
  RUNELAY_ALLOW_PRIVATE_URLS: flag,
  RUNELAY_SETUP_TOKEN: z.string().min(16).optional(),
  RUNELAY_RATE_LIMIT_PER_MINUTE: perMinute(240),
  RUNELAY_ORG_RATE_LIMIT_PER_MINUTE: perMinute(1200),
  RUNELAY_IP_RATE_LIMIT_PER_MINUTE: perMinute(300),
  RUNELAY_AUTH_RATE_LIMIT_PER_MINUTE: perMinute(10),
  RUNELAY_LOGIN_MAX_FAILURES: z.coerce.number().int().min(1).default(5),
  RUNELAY_BODY_LIMIT_BYTES: bytes(1024 * 1024),
  RUNELAY_IMPORT_BODY_LIMIT_BYTES: bytes(25 * 1024 * 1024),
  RUNELAY_IDLE_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(255).default(120),
  RUNELAY_QUOTAS: flag,
  RUNELAY_MAX_MEMORIES: z.coerce.number().int().min(1).default(10_000),
  RUNELAY_MAX_SKILL_FILES: z.coerce.number().int().min(1).default(5_000),
  RUNELAY_MAX_MEMORY_VERSIONS: z.coerce.number().int().min(1).default(50),
  RUNELAY_MAX_IMPORT_ITEMS: z.coerce.number().int().min(1).default(500),
  RUNELAY_DESKTOP: flag,
  RUNELAY_DOCKER: flag,
  RUNELAY_TELEMETRY: flagOn,
  RUNELAY_TELEMETRY_URL: z.url().default("https://runelay.cloud/v1/telemetry/ping"),
  RUNELAY_COMMUNITY_CATALOG: flagOn,
  DO_NOT_TRACK: doNotTrack,
  RUNELAY_UPDATER_URL: z.url().optional(),
  RUNELAY_UPDATER_TOKEN: z.string().min(16).optional(),
  RUNELAY_OAUTH_BROKER_URL: z
    .url()
    .default("https://auth.runelay.com")
    .transform((url) => url.replace(/\/$/, "")),
  RUNELAY_OAUTH_BROKER_DISABLED: flag,
  RUNELAY_GOOGLE_CLIENT_ID: z.string().optional(),
  RUNELAY_GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  GITHUB_TOKEN: z.string().optional(),
  WEB_DIST: z.string().default("../web/dist"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().default(4312),
});

export const serverEnvSchema = baseEnvSchema.transform(
  (env): z.infer<typeof baseEnvSchema> => (env.RUNELAY_CLOUD_MODE ? { ...env, ...CLOUD_MODE_OVERRIDES } : env),
);
