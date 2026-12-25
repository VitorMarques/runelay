export const RATE_LIMIT_MAX_KEYS = 100_000;

export const EVICTION_TARGET_RATIO = 0.9;

export const LOGIN_LOCKOUT = {
  baseMs: 30_000,
  maxMs: 15 * 60_000,
  failureWindowMs: 15 * 60_000,
  sweepEveryMs: 60_000,
  maxAccounts: 100_000,
  maxInFlight: 1,
  inFlightRetryAfterSeconds: 1,
} as const;

export const JSON_MEDIA_TYPE = "application/json";

export const IPV6_BUCKET_HEXTETS = 4;

export const IPV4_MAPPED_PREFIX = [0, 0, 0, 0, 0, 0xffff] as const;

export const AUTH_PATH_PREFIX = "/v1/auth/";

export const SIGN_IN_PATH = "/v1/auth/sign-in/email";

export const CREDENTIAL_PATH =
  /^\/v1\/auth\/(sign-in\/|sign-up\/|change-password|change-email|reset-password|forget-password|request-password-reset)/;

export const PUBLIC_PATH_PREFIXES = [
  AUTH_PATH_PREFIX,
  "/v1/setup",
  "/v1/cli/auth",
  "/v1/invitations/",
  "/v1/google/files/",
] as const;

export const LARGE_BODY_PATH = /^\/v1\/(memories\/import|sources\/import|skills)(\/|$)/;

export const REDACTED_SEGMENT = ":redacted";

export const SECRET_PATHS = [
  /^(\/v1\/invitations\/)[^/]+/,
  /^(\/v1\/google\/files\/)[^/]+/,
  /^(\/v1\/cli\/auth\/requests\/)[^/]+/,
  /^(\/v1\/cli\/auth\/)(?!approve$|requests\/)[^/]+/,
];

export const TOKEN_LIKE_SEGMENT =
  /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9_-]{32,}$|^[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_.-]{16,}$/;

export const HSTS_VALUE = "max-age=63072000; includeSubDomains";

export const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
