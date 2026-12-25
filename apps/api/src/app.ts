import { serveStatic } from "@hono/bun";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { env } from "@/config/env";
import { activityRoutes, onboardingRoutes, toolsRoutes } from "@/modules/activity/routes/activity.routes";
import { apiKeysRoutes } from "@/modules/api-keys/routes/api-keys.routes";
import { authRoutes } from "@/modules/auth/routes/auth.routes";
import { catalogRoutes } from "@/modules/catalog/routes/catalog.routes";
import { cliRoutes } from "@/modules/cli/routes/cli.routes";
import { contextRoutes } from "@/modules/context/routes/context.routes";
import { gatewayRoutes } from "@/modules/gateway/routes/gateway.routes";
import { googleFilesRoutes } from "@/modules/google/routes/google-files.routes";
import { memoriesRoutes } from "@/modules/memories/routes/memories.routes";
import { memoryFoldersRoutes } from "@/modules/memory-folders/routes/memory-folders.routes";
import { oauthRoutes } from "@/modules/oauth/routes/oauth.routes";
import { meRoutes, organizationsRoutes } from "@/modules/organizations/routes/organizations.routes";
import { rolesRoutes } from "@/modules/organizations/routes/role.routes";
import { invitationsRoutes, membersRoutes, teamInvitationsRoutes } from "@/modules/organizations/routes/team.routes";
import { approvalsRoutes } from "@/modules/policies/routes/approvals.routes";
import { policiesRoutes } from "@/modules/policies/routes/policies.routes";
import { secretsRoutes } from "@/modules/secrets/routes/secrets.routes";
import { skillsRoutes } from "@/modules/skills/routes/skills.routes";
import { sourcesRoutes } from "@/modules/sources/routes/sources.routes";
import { systemRoutes } from "@/modules/system/routes/system.routes";
import { AUTH_PATH_PREFIX, SIGN_IN_PATH } from "@/shared/constants/edge.constants";
import { respondError } from "@/shared/http";
import { accessLog } from "@/shared/middlewares/access-log";
import { requestBodyLimit } from "@/shared/middlewares/body-limit";
import { credentialJsonOnly, loginLockout } from "@/shared/middlewares/login-lockout";
import { publicRateLimit } from "@/shared/middlewares/rate-limit";
import { securityHeaders } from "@/shared/middlewares/security-headers";

const v1 = new Hono()
  .route("/", authRoutes)
  .route("/me", meRoutes)
  .route("/organizations/members", membersRoutes)
  .route("/organizations/invitations", teamInvitationsRoutes)
  .route("/organizations/roles", rolesRoutes)
  .route("/organizations", organizationsRoutes)
  .route("/invitations", invitationsRoutes)
  .route("/sources", sourcesRoutes)
  .route("/catalog", catalogRoutes)
  .route("/api-keys", apiKeysRoutes)
  .route("/cli", cliRoutes)
  .route("/oauth", oauthRoutes)
  .route("/google", googleFilesRoutes)
  .route("/memories", memoriesRoutes)
  .route("/memory-folders", memoryFoldersRoutes)
  .route("/skills", skillsRoutes)
  .route("/secrets", secretsRoutes)
  .route("/policies", policiesRoutes)
  .route("/approvals", approvalsRoutes)
  .route("/context", contextRoutes)
  .route("/activity", activityRoutes)
  .route("/onboarding", onboardingRoutes)
  .route("/tools", toolsRoutes)
  .route("/system", systemRoutes)
  .route("/mcp", gatewayRoutes);

export const app = new Hono()
  .use(accessLog)
  .use(securityHeaders)
  .get("/health", (c) => c.text("ok"))
  .use("/v1/*", publicRateLimit)
  .use("/v1/*", requestBodyLimit)
  .use(`${AUTH_PATH_PREFIX}*`, credentialJsonOnly)
  .use(SIGN_IN_PATH, loginLockout)
  .route("/v1", v1)
  .all("/v1/*", (c) => respondError(c, "NOT_FOUND"))
  .use("/assets/*", compress())
  .use("/assets/*", async (c, next) => {
    await next();
    if (c.res.ok && !c.res.headers.get("content-type")?.startsWith("text/html"))
      c.header("Cache-Control", "public, max-age=31536000, immutable");
  })
  .use("*", serveStatic({ root: env.WEB_DIST }))
  .get("*", serveStatic({ root: env.WEB_DIST, path: "index.html" }))
  .notFound((c) => respondError(c, "NOT_FOUND"))
  .onError((error, c) => {
    console.error(error);
    return respondError(c, "INTERNAL");
  });

export type AppType = typeof app;
