import {
  activityRangeSchema,
  bulkMemoryDeleteSchema,
  bulkMemoryFolderSchema,
  bulkMemoryVisibilitySchema,
  createMemorySchema,
  importMemoriesSchema,
  listMemoriesSchema,
  updateMemorySchema,
} from "@runelay/shared";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { requireOrganization } from "@/modules/auth/middlewares/authenticate";
import { MEMORY_PIN_API_KEY_MESSAGE } from "@/modules/memories/constants/memory.constants";
import {
  createMemory,
  deleteMemories,
  deleteMemory,
  describeMemoryGraph,
  describeMemoryHealth,
  findMemory,
  importMemories,
  listMemories,
  listMemoryVersions,
  moveMemories,
  setMemoriesVisibility,
  updateMemory,
} from "@/modules/memories/services/memory.service";
import { requirePermission } from "@/modules/organizations/middlewares/require-permission";
import { respond, respondError } from "@/shared/http";
import type { AppEnv } from "@/shared/types/app.types";
import { allowVisibility } from "@/shared/utils/visibility";
import { validate } from "@/shared/validator";

export const memoriesRoutes = new Hono<AppEnv>()
  .use(requireOrganization)
  .get("/", validate("query", listMemoriesSchema), (c) =>
    respond(c, listMemories(c.var.organizationId, c.req.valid("query"), c.var.viewerId)),
  )
  .post("/", requirePermission("memories.write"), validate("json", createMemorySchema), async (c) => {
    const input = c.req.valid("json");
    if (input.pinned && c.var.authMethod !== "session") return respondError(c, "FORBIDDEN", MEMORY_PIN_API_KEY_MESSAGE);
    const allowed = await allowVisibility(input.visibility, c.var.viewerId);
    if (allowed.error) return respond(c, allowed);
    return respond(c, createMemory(c.var.organizationId, input, null, c.var.viewerId), 201);
  })
  .get("/health", validate("query", activityRangeSchema), compress(), (c) =>
    respond(c, describeMemoryHealth(c.var.organizationId, c.req.valid("query").days, c.var.viewerId)),
  )
  .get("/graph", compress(), (c) => respond(c, describeMemoryGraph(c.var.organizationId, c.var.viewerId)))
  .post("/bulk/folder", requirePermission("memories.write"), validate("json", bulkMemoryFolderSchema), (c) =>
    respond(c, moveMemories(c.var.organizationId, c.req.valid("json"), c.var.viewerId, c.var.authMethod)),
  )
  .patch(
    "/bulk/visibility",
    requirePermission("memories.write"),
    validate("json", bulkMemoryVisibilitySchema),
    async (c) => {
      const input = c.req.valid("json");
      const allowed = await allowVisibility(input.visibility, c.var.viewerId);
      if (allowed.error) return respond(c, allowed);
      return respond(c, setMemoriesVisibility(c.var.organizationId, input, c.var.viewerId));
    },
  )
  .post("/bulk/delete", requirePermission("memories.delete"), validate("json", bulkMemoryDeleteSchema), (c) =>
    respond(c, deleteMemories(c.var.organizationId, c.req.valid("json"), c.var.viewerId)),
  )
  .post("/import", requirePermission("memories.write"), validate("json", importMemoriesSchema), (c) =>
    respond(c, importMemories(c.var.organizationId, c.req.valid("json"), c.var.viewerId, c.var.authMethod)),
  )
  .get("/:slug", (c) => respond(c, findMemory(c.var.organizationId, c.req.param("slug"), c.var.viewerId)))
  .patch("/:slug", requirePermission("memories.write"), validate("json", updateMemorySchema), async (c) => {
    const input = c.req.valid("json");
    if (input.pinned !== undefined && c.var.authMethod !== "session") {
      return respondError(c, "FORBIDDEN", MEMORY_PIN_API_KEY_MESSAGE);
    }
    const allowed = await allowVisibility(input.visibility, c.var.viewerId);
    if (allowed.error) return respond(c, allowed);
    return respond(c, updateMemory(c.var.organizationId, c.req.param("slug"), input, c.var.viewerId, c.var.authMethod));
  })
  .delete("/:slug", requirePermission("memories.delete"), (c) =>
    respond(c, deleteMemory(c.var.organizationId, c.req.param("slug"), c.var.viewerId)),
  )
  .get("/:slug/versions", (c) =>
    respond(c, listMemoryVersions(c.var.organizationId, c.req.param("slug"), c.var.viewerId)),
  );
