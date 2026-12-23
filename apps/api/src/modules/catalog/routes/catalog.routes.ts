import { catalogQuerySchema, installCatalogSchema, ok } from "@runelay/shared";
import { Hono } from "hono";
import { requireOrganization } from "@/modules/auth/middlewares/authenticate";
import { installCatalogItem, listCatalog } from "@/modules/catalog/services/catalog.service";
import { requirePermission } from "@/modules/organizations/middlewares/require-permission";
import { redactView } from "@/modules/sources/utils/redact-config";
import { respond } from "@/shared/http";
import type { AppEnv } from "@/shared/types/app.types";
import { validate } from "@/shared/validator";

export const catalogRoutes = new Hono<AppEnv>()
  .use(requireOrganization)
  .get("/", validate("query", catalogQuerySchema), async (c) =>
    respond(c, await listCatalog(c.var.organizationId, c.req.valid("query").query)),
  )
  .post("/install", requirePermission("connections.create"), validate("json", installCatalogSchema), async (c) => {
    const { id, token, services, name } = c.req.valid("json");
    const installed = await installCatalogItem(
      c.var.organizationId,
      id,
      { authMethod: c.var.authMethod, role: c.var.role, viewerId: c.var.viewerId },
      { token, services, name },
    );
    return respond(c, installed.error ? installed : ok(redactView(installed.data)), 201);
  });
