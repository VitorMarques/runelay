import {
  createSkillSchema,
  exportSkillsSchema,
  githubSkillSourceSchema,
  importSkillsSchema,
  installGithubSkillSchema,
  installGithubSkillsSchema,
  listSkillsSchema,
  updateSkillSchema,
  uploadSkillSchema,
} from "@runelay/shared";
import { Hono } from "hono";
import { z } from "zod";
import { requireOrganization } from "@/modules/auth/middlewares/authenticate";
import { requirePermission } from "@/modules/organizations/middlewares/require-permission";
import { githubRateLimit } from "@/modules/skills/middlewares/github-rate-limit";
import {
  discoverGithubSkills,
  installGithubSkill,
  installGithubSkills,
} from "@/modules/skills/services/github-skill.service";
import {
  createSkill,
  deleteSkill,
  exportSkills,
  findSkill,
  findSkillFile,
  importSkills,
  installSkillDocument,
  listSkills,
  updateSkill,
} from "@/modules/skills/services/skill.service";
import { respond } from "@/shared/http";
import type { AppEnv } from "@/shared/types/app.types";
import { allowVisibility } from "@/shared/utils/visibility";
import { validate } from "@/shared/validator";

const skillFileQuerySchema = z.object({ path: z.string().trim().min(1) });

export const skillsRoutes = new Hono<AppEnv>()
  .use(requireOrganization)
  .get("/", validate("query", listSkillsSchema), (c) =>
    respond(c, listSkills(c.var.organizationId, c.req.valid("query"), c.var.viewerId)),
  )
  .post("/", requirePermission("skills.write"), validate("json", createSkillSchema), async (c) => {
    const input = c.req.valid("json");
    const allowed = await allowVisibility(input.visibility, c.var.viewerId);
    if (allowed.error) return respond(c, allowed);
    return respond(c, createSkill(c.var.organizationId, input, c.var.viewerId), 201);
  })
  .post("/export", validate("json", exportSkillsSchema), (c) =>
    respond(c, exportSkills(c.var.organizationId, c.req.valid("json").slugs, c.var.viewerId)),
  )
  .post("/import", requirePermission("skills.write"), validate("json", importSkillsSchema), (c) =>
    respond(c, importSkills(c.var.organizationId, c.req.valid("json"), c.var.viewerId)),
  )
  .post("/upload", requirePermission("skills.write"), validate("json", uploadSkillSchema), (c) => {
    const { filename, content } = c.req.valid("json");
    const name = filename.slice(0, filename.lastIndexOf("."));
    return respond(c, installSkillDocument(c.var.organizationId, { filename: name, content }), 201);
  })
  .post("/upload/private", requirePermission("skills.write"), validate("json", uploadSkillSchema), async (c) => {
    const { organizationId, viewerId } = c.var;
    const allowed = await allowVisibility("private", viewerId);
    if (allowed.error) return respond(c, allowed);
    const { filename, content } = c.req.valid("json");
    const name = filename.slice(0, filename.lastIndexOf("."));
    return respond(
      c,
      installSkillDocument(organizationId, { filename: name, content, visibility: "private" }, viewerId),
      201,
    );
  })
  .post(
    "/github/discover",
    requirePermission("skills.write"),
    githubRateLimit,
    validate("json", githubSkillSourceSchema),
    async (c) => respond(c, await discoverGithubSkills(c.req.valid("json").source)),
  )
  .post(
    "/github/install",
    requirePermission("skills.write"),
    githubRateLimit,
    validate("json", installGithubSkillSchema),
    async (c) => {
      const { source, skill } = c.req.valid("json");
      return respond(c, await installGithubSkill(c.var.organizationId, source, skill), 201);
    },
  )
  .post(
    "/github/install-many",
    requirePermission("skills.write"),
    githubRateLimit,
    validate("json", installGithubSkillsSchema),
    async (c) => {
      const input = c.req.valid("json");
      const allowed = await allowVisibility(input.visibility, c.var.viewerId);
      if (allowed.error) return respond(c, allowed);
      return respond(c, await installGithubSkills(c.var.organizationId, input, c.var.viewerId));
    },
  )
  .get("/:slug", (c) => respond(c, findSkill(c.var.organizationId, c.req.param("slug"), c.var.viewerId)))
  .patch("/:slug", requirePermission("skills.write"), validate("json", updateSkillSchema), async (c) => {
    const input = c.req.valid("json");
    const allowed = await allowVisibility(input.visibility, c.var.viewerId);
    if (allowed.error) return respond(c, allowed);
    return respond(c, updateSkill(c.var.organizationId, c.req.param("slug"), input, c.var.viewerId));
  })
  .delete("/:slug", requirePermission("skills.delete"), (c) =>
    respond(c, deleteSkill(c.var.organizationId, c.req.param("slug"), c.var.viewerId)),
  )
  .get("/:slug/files", validate("query", skillFileQuerySchema), (c) =>
    respond(c, findSkillFile(c.var.organizationId, c.req.param("slug"), c.req.valid("query").path, c.var.viewerId)),
  );
