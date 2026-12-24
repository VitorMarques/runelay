import {
  addSourceAccountSchema,
  bulkSourceContextSchema,
  bulkSourceVisibilitySchema,
  createSourceSchema,
  detectSourceAuthSchema,
  importSourcesSchema,
  listSourcesSchema,
  listSourceToolsSchema,
  ok,
  type Result,
  type SourceView,
  updateSourceSchema,
} from "@runelay/shared";
import { Hono } from "hono";
import { requireOrganization } from "@/modules/auth/middlewares/authenticate";
import { startLogin } from "@/modules/oauth/services/oauth.service";
import { requirePermission } from "@/modules/organizations/middlewares/require-permission";
import { detectSourceAuth } from "@/modules/sources/services/auth-detection.service";
import {
  addSourceAccount,
  createSource,
  ensureLoginAllowed,
  findSourceView,
  importSources,
  linkSourcesContext,
  listSourceViews,
  removeSource,
  setSourcesVisibility,
  summarizeSources,
  testSource,
  updateSource,
} from "@/modules/sources/services/source.service";
import { findSourceTools } from "@/modules/sources/services/source-tools.service";
import { redactView } from "@/modules/sources/utils/redact-config";
import { respond } from "@/shared/http";
import type { AppEnv } from "@/shared/types/app.types";
import { validate } from "@/shared/validator";

const actorOf = ({ authMethod, role, viewerId }: AppEnv["Variables"]) => ({ authMethod, role, viewerId });

const redacted = (view: Result<SourceView>): Result<SourceView> => (view.error ? view : ok(redactView(view.data)));

export const sourcesRoutes = new Hono<AppEnv>()
  .use(requireOrganization)
  .get("/", validate("query", listSourcesSchema), (c) => {
    const views = listSourceViews(c.var.organizationId, c.req.valid("query").status, c.var.viewerId);
    return respond(c, views.error ? views : ok(views.data.map(redactView)));
  })
  .post("/", requirePermission("connections.create"), validate("json", createSourceSchema), async (c) =>
    respond(c, redacted(await createSource(c.var.organizationId, c.req.valid("json"), actorOf(c.var))), 201),
  )
  .get("/summary", (c) => respond(c, summarizeSources(c.var.organizationId, c.var.viewerId)))
  .patch(
    "/bulk/visibility",
    requirePermission("connections.edit"),
    validate("json", bulkSourceVisibilitySchema),
    async (c) => respond(c, await setSourcesVisibility(c.var.organizationId, c.req.valid("json"), c.var.viewerId)),
  )
  .post(
    "/bulk/context",
    requirePermission("connections.context"),
    validate("json", bulkSourceContextSchema),
    async (c) => respond(c, await linkSourcesContext(c.var.organizationId, c.req.valid("json"), c.var.viewerId)),
  )
  .post("/import", requirePermission("connections.create"), validate("json", importSourcesSchema), async (c) =>
    respond(c, await importSources(c.var.organizationId, c.req.valid("json"), actorOf(c.var))),
  )
  .post("/detect-auth", validate("json", detectSourceAuthSchema), async (c) =>
    respond(c, await detectSourceAuth(c.req.valid("json").url)),
  )
  .get("/:name", (c) => {
    const view = findSourceView({ organizationId: c.var.organizationId, name: c.req.param("name") }, c.var.viewerId);
    return respond(c, redacted(view));
  })
  .get("/:name/tools", validate("query", listSourceToolsSchema), async (c) =>
    respond(
      c,
      await findSourceTools(
        { organizationId: c.var.organizationId, name: c.req.param("name") },
        c.req.valid("query"),
        c.var.viewerId,
      ),
    ),
  )
  .patch("/:name", requirePermission("connections.edit"), validate("json", updateSourceSchema), async (c) =>
    respond(
      c,
      redacted(
        await updateSource(
          { organizationId: c.var.organizationId, name: c.req.param("name") },
          c.req.valid("json"),
          actorOf(c.var),
        ),
      ),
    ),
  )
  .delete("/:name", requirePermission("connections.delete"), async (c) =>
    respond(c, await removeSource({ organizationId: c.var.organizationId, name: c.req.param("name") }, c.var.viewerId)),
  )
  .post(
    "/:name/accounts",
    requirePermission("connections.create"),
    validate("json", addSourceAccountSchema),
    async (c) =>
      respond(
        c,
        redacted(
          await addSourceAccount(
            { organizationId: c.var.organizationId, name: c.req.param("name") },
            c.req.valid("json").name,
            actorOf(c.var),
          ),
        ),
        201,
      ),
  )
  .post("/:name/test", async (c) =>
    respond(
      c,
      redacted(await testSource({ organizationId: c.var.organizationId, name: c.req.param("name") }, c.var.viewerId)),
    ),
  )
  .post("/:name/oauth", requirePermission("connections.edit"), async (c) => {
    const key = { organizationId: c.var.organizationId, name: c.req.param("name") };
    const allowed = ensureLoginAllowed(key, actorOf(c.var));
    return respond(c, allowed.error ? allowed : await startLogin(key, c.var.viewerId));
  });
