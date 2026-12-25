import {
  createMemoryFolderSchema,
  createRestrictedMemoryFolderSchema,
  updateMemoryFolderAccessSchema,
  updateMemoryFolderSchema,
} from "@runelay/shared";
import { Hono } from "hono";
import { refuseApiKeys, requireOrganization } from "@/modules/auth/middlewares/authenticate";
import {
  createMemoryFolder,
  createRestrictedMemoryFolder,
  deleteMemoryFolder,
  listMemoryFolders,
  updateMemoryFolder,
  updateMemoryFolderAccess,
} from "@/modules/memory-folders/services/memory-folder.service";
import { requirePermission } from "@/modules/organizations/middlewares/require-permission";
import { respond } from "@/shared/http";
import type { AppEnv } from "@/shared/types/app.types";
import { validate } from "@/shared/validator";

export const memoryFoldersRoutes = new Hono<AppEnv>()
  .use(requireOrganization)
  .get("/", (c) => respond(c, listMemoryFolders(c.var.organizationId, c.var.viewerId)))
  .post("/", requirePermission("folders.manage"), validate("json", createMemoryFolderSchema), (c) =>
    respond(c, createMemoryFolder(c.var.organizationId, c.req.valid("json"), c.var.viewerId), 201),
  )
  .post(
    "/restricted",
    refuseApiKeys(),
    requirePermission("folders.manage"),
    requirePermission("roles.manage"),
    validate("json", createRestrictedMemoryFolderSchema),
    (c) => respond(c, createRestrictedMemoryFolder(c.var.organizationId, c.var.viewerId, c.req.valid("json")), 201),
  )
  .patch("/:id", requirePermission("folders.manage"), validate("json", updateMemoryFolderSchema), (c) =>
    respond(
      c,
      updateMemoryFolder(
        c.var.organizationId,
        c.req.param("id"),
        c.req.valid("json"),
        c.var.viewerId,
        c.var.authMethod,
      ),
    ),
  )
  .patch(
    "/:id/access",
    refuseApiKeys(),
    requirePermission("roles.manage"),
    validate("json", updateMemoryFolderAccessSchema),
    (c) =>
      respond(
        c,
        updateMemoryFolderAccess(c.var.organizationId, c.var.viewerId, c.req.param("id"), c.req.valid("json")),
      ),
  )
  .delete("/:id", requirePermission("folders.manage"), (c) =>
    respond(c, deleteMemoryFolder(c.var.organizationId, c.req.param("id"), c.var.viewerId)),
  );
