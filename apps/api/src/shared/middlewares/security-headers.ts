import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { secureHeaders } from "hono/secure-headers";
import { env } from "@/config/env";
import { HSTS_VALUE, INLINE_SCRIPT } from "@/shared/constants/edge.constants";

export const inlineScriptHashes = (html: string) =>
  [...html.matchAll(INLINE_SCRIPT)]
    .map((match) => match[1] ?? "")
    .filter((script) => script.trim())
    .map((script) => `'sha256-${createHash("sha256").update(script).digest("base64")}'`);

const indexHtml = join(env.WEB_DIST, "index.html");

const scriptHashes = existsSync(indexHtml) ? inlineScriptHashes(readFileSync(indexHtml, "utf8")) : [];

export const createSecurityHeaders = () =>
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", ...scriptHashes],
      styleSrc: ["'self'", "'unsafe-inline'"],
      fontSrc: ["'self'", "data:"],
      imgSrc: ["'self'", "data:", "blob:", "https:"],
      connectSrc: ["'self'"],
      workerSrc: ["'self'", "blob:"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
    },
    strictTransportSecurity: env.PUBLIC_URL.startsWith("https://") ? HSTS_VALUE : false,
    referrerPolicy: "no-referrer",
    xContentTypeOptions: "nosniff",
    xFrameOptions: "DENY",
    crossOriginOpenerPolicy: false,
    crossOriginResourcePolicy: "same-origin",
  });

export const securityHeaders = createSecurityHeaders();
