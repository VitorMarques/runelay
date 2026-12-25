import { randomBytes } from "node:crypto";
import {
  type AuthUser,
  type CreatedInvitationView,
  type CreateInvitationInput,
  fail,
  INVITE_PATH,
  type InvitationPreviewView,
  type MeView,
  ok,
  type Result,
  type SignUpBlock,
} from "@runelay/shared";
import { env } from "@/config/env";
import { findMembership, instanceAdminBelongsTo } from "@/modules/auth/repositories/membership.repository";
import { MEMBER_INVITE_FORBIDDEN_MESSAGE } from "@/modules/organizations/constants/role.constants";
import { INVITATION_EMAIL_MISMATCH_MESSAGE, INVITATION_TTL_MS } from "@/modules/organizations/constants/team.constants";
import {
  findInviteByHash,
  insertInvite,
  redeemInvite,
  revokeInvite,
} from "@/modules/organizations/repositories/invitation.repository";
import { insertMember } from "@/modules/organizations/repositories/member.repository";
import { switchOrganization } from "@/modules/organizations/services/organization.service";
import { ensurePermission } from "@/modules/organizations/services/permission.service";
import { assignableRole } from "@/modules/organizations/services/role.service";
import type { InviteLookupRow, TeamActor } from "@/modules/organizations/types/team.types";
import { hashToken } from "@/shared/crypto";

const activeInvite = (token: string): Result<InviteLookupRow> => {
  const invite = findInviteByHash(hashToken(token));
  if (invite.error) return invite;
  if (!invite.data) return fail("INVITATION_NOT_FOUND");
  return invite.data.active ? ok(invite.data) : fail("INVITATION_EXPIRED");
};

const signUpBlock = (organizationId: string, email: string | undefined): SignUpBlock | null => {
  if (env.ALLOW_SIGNUP) return null;
  if (!instanceAdminBelongsTo(organizationId)) return "organization";
  return email ? null : "email";
};

export const createInvitation = async (
  organizationId: string,
  actor: TeamActor,
  { role, label, email }: CreateInvitationInput,
): Promise<Result<CreatedInvitationView>> => {
  const assigned = assignableRole(
    organizationId,
    actor.userId,
    role,
    "members.invite",
    MEMBER_INVITE_FORBIDDEN_MESSAGE,
  );
  if (assigned.error) return assigned;
  const token = randomBytes(32).toString("base64url");
  const created = insertInvite(
    {
      id: crypto.randomUUID(),
      tokenHash: hashToken(token),
      organizationId,
      role,
      createdBy: actor.userId,
      expiresAt: new Date(Date.now() + INVITATION_TTL_MS).toISOString(),
      label: label || email || null,
      email: email ?? null,
    },
    assigned.data.name,
  );
  if (created.error) return created;
  return ok({
    ...created.data,
    link: `${env.PUBLIC_URL}${INVITE_PATH}?token=${token}`,
    signUpBlockedBy: signUpBlock(organizationId, email),
  });
};

export const cancelInvitation = (organizationId: string, actor: TeamActor, id: string): Result<{ revoked: true }> => {
  const allowed = ensurePermission(organizationId, actor.userId, "members.invite", MEMBER_INVITE_FORBIDDEN_MESSAGE);
  if (allowed.error) return allowed;
  const revoked = revokeInvite(organizationId, id);
  if (revoked.error) return revoked;
  return revoked.data ? ok({ revoked: true as const }) : fail("INVITATION_NOT_FOUND");
};

export const previewInvitation = (token: string): Result<InvitationPreviewView> => {
  const invite = activeInvite(token);
  if (invite.error) return invite;
  const { organizationName, organizationLogo, email, role, roleName, expiresAt } = invite.data;
  return ok({ organizationName, organizationLogo, email, role, roleName, expiresAt });
};

export const acceptInvitation = async (headers: Headers, user: AuthUser, token: string): Promise<Result<MeView>> => {
  const invite = activeInvite(token);
  if (invite.error) return invite;
  const { organizationId, role, email, createdBy } = invite.data;
  const membership = findMembership(user.id, organizationId);
  if (membership.error) return membership;
  if (!membership.data) {
    if (email && email !== user.email.toLowerCase()) return fail("FORBIDDEN", INVITATION_EMAIL_MISMATCH_MESSAGE);
    const inviter = assignableRole(organizationId, createdBy, role, "members.invite", MEMBER_INVITE_FORBIDDEN_MESSAGE);
    if (inviter.error) return fail("INVITATION_NOT_FOUND");
    const redeemed = redeemInvite(hashToken(token), () => insertMember(organizationId, user.id, role));
    if (redeemed.error) return redeemed;
    if (!redeemed.data) return fail("INVITATION_NOT_FOUND");
  }
  return switchOrganization(headers, user, organizationId);
};
