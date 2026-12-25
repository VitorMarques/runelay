import { createInvitationSchema, listTeamQuerySchema, updateMemberRoleSchema } from "@runelay/shared";
import { Hono } from "hono";
import { requireAccount, requireSession } from "@/modules/auth/middlewares/authenticate";
import {
  acceptInvitation,
  cancelInvitation,
  createInvitation,
  previewInvitation,
} from "@/modules/organizations/services/invitation.service";
import { changeMemberRole, listTeam, removeMember } from "@/modules/organizations/services/member.service";
import { respond } from "@/shared/http";
import type { AccountEnv, SessionEnv } from "@/shared/types/app.types";
import { validate } from "@/shared/validator";

const actorOf = ({ userId }: SessionEnv["Variables"]) => ({ userId });

export const membersRoutes = new Hono<SessionEnv>()
  .use(requireSession)
  .get("/", validate("query", listTeamQuerySchema), (c) =>
    respond(c, listTeam(c.var.organizationId, c.var.userId, c.req.valid("query"))),
  )
  .patch("/:memberId", validate("json", updateMemberRoleSchema), (c) =>
    respond(c, changeMemberRole(c.var.organizationId, actorOf(c.var), c.req.param("memberId"), c.req.valid("json"))),
  )
  .delete("/:memberId", async (c) =>
    respond(c, await removeMember(c.var.organizationId, actorOf(c.var), c.req.param("memberId"))),
  );

export const teamInvitationsRoutes = new Hono<SessionEnv>()
  .use(requireSession)
  .post("/", validate("json", createInvitationSchema), async (c) =>
    respond(c, await createInvitation(c.var.organizationId, actorOf(c.var), c.req.valid("json")), 201),
  )
  .delete("/:id", (c) => respond(c, cancelInvitation(c.var.organizationId, actorOf(c.var), c.req.param("id"))));

export const invitationsRoutes = new Hono<AccountEnv>()
  .get("/:token", (c) => respond(c, previewInvitation(c.req.param("token"))))
  .post("/:token/accept", requireAccount, async (c) =>
    respond(c, await acceptInvitation(c.req.raw.headers, c.var.user, c.req.param("token"))),
  );
