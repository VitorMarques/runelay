import { createRoleSchema, updateRoleSchema } from "@runelay/shared";
import { Hono } from "hono";
import { requireSession } from "@/modules/auth/middlewares/authenticate";
import { createRole, deleteRole, listRoles, updateRole } from "@/modules/organizations/services/role.service";
import { respond } from "@/shared/http";
import type { SessionEnv } from "@/shared/types/app.types";
import { validate } from "@/shared/validator";

export const rolesRoutes = new Hono<SessionEnv>()
  .use(requireSession)
  .get("/", (c) => respond(c, listRoles(c.var.organizationId)))
  .post("/", validate("json", createRoleSchema), async (c) =>
    respond(c, await createRole(c.var.organizationId, c.var.userId, c.req.valid("json")), 201),
  )
  .patch("/:id", validate("json", updateRoleSchema), async (c) =>
    respond(c, await updateRole(c.var.organizationId, c.var.userId, c.req.param("id"), c.req.valid("json"))),
  )
  .delete("/:id", (c) => respond(c, deleteRole(c.var.organizationId, c.var.userId, c.req.param("id"))));
