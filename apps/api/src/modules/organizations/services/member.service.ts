import {
  fail,
  type ListTeamQuery,
  type MemberView,
  ok,
  type Result,
  type TeamEntryView,
  type UpdateMemberRoleInput,
} from "@runelay/shared";
import { ensurePersonalOrganization } from "@/modules/auth/repositories/membership.repository";
import { disconnectSource } from "@/modules/connectors/services/connection.service";
import { TEAM_MANAGE_FORBIDDEN_MESSAGE } from "@/modules/organizations/constants/team.constants";
import { listActiveInvites } from "@/modules/organizations/repositories/invitation.repository";
import {
  deleteMemberRow,
  findMemberRow,
  listMemberRows,
  listPrivateSourceNames,
  moveSessionsOff,
  updateMemberRole,
} from "@/modules/organizations/repositories/member.repository";
import { accessOf, ensurePermission } from "@/modules/organizations/services/permission.service";
import { assignableRole, withinReach } from "@/modules/organizations/services/role.service";
import type { InvitationRow, TeamActor } from "@/modules/organizations/types/team.types";
import { foldText } from "@/shared/utils/fold-text";

const NO_INVITES = ok<InvitationRow[]>([]);

const NO_MEMBERS = ok<MemberView[]>([]);

export const listTeam = (
  organizationId: string,
  viewerId: string,
  { query, status }: ListTeamQuery,
): Result<TeamEntryView[]> => {
  const access = accessOf(organizationId, viewerId);
  if (access.error) return access;
  const members = status === "invited" ? NO_MEMBERS : listMemberRows(organizationId);
  if (members.error) return members;
  const showInvites = status !== "member" && access.data.permissions.includes("members.invite");
  const invites = showInvites ? listActiveInvites(organizationId) : NO_INVITES;
  if (invites.error) return invites;
  const needle = foldText(query ?? "");
  const matches = (...fields: (string | null)[]) =>
    !needle || fields.some((field) => field !== null && foldText(field).includes(needle));
  return ok([
    ...members.data
      .filter(({ name, email }) => matches(name, email))
      .map((member) => ({ kind: "member" as const, ...member })),
    ...invites.data
      .filter(({ label }) => matches(label))
      .map((invite) => ({ kind: "invite" as const, ...invite, link: "" })),
  ]);
};

const findTarget = (organizationId: string, memberId: string): Result<MemberView> => {
  const member = findMemberRow(organizationId, memberId);
  if (member.error) return member;
  if (!member.data) return fail("MEMBER_NOT_FOUND");
  return member.data.role === "owner" ? fail("OWNER_LOCKED") : ok(member.data);
};

const manageTarget = (organizationId: string, actor: TeamActor, member: MemberView): Result<null> => {
  const access = ensurePermission(organizationId, actor.userId, "members.manage", TEAM_MANAGE_FORBIDDEN_MESSAGE);
  if (access.error) return access;
  const target = accessOf(organizationId, member.userId);
  if (target.error) return target;
  return withinReach(organizationId, access.data, target.data.permissions, [member.role]);
};

export const changeMemberRole = (
  organizationId: string,
  actor: TeamActor,
  memberId: string,
  { role }: UpdateMemberRoleInput,
): Result<MemberView> => {
  const member = findTarget(organizationId, memberId);
  if (member.error) return member;
  const managed = manageTarget(organizationId, actor, member.data);
  if (managed.error) return managed;
  const assigned = assignableRole(organizationId, actor.userId, role, "members.manage", TEAM_MANAGE_FORBIDDEN_MESSAGE);
  if (assigned.error) return assigned;
  const updated = updateMemberRole(organizationId, memberId, role);
  return updated.error ? updated : ok({ ...member.data, role, roleName: assigned.data.name });
};

export const removeMember = async (
  organizationId: string,
  actor: TeamActor,
  memberId: string,
): Promise<Result<{ removed: true }>> => {
  const member = findTarget(organizationId, memberId);
  if (member.error) return member;
  const { userId } = member.data;
  if (userId !== actor.userId) {
    const managed = manageTarget(organizationId, actor, member.data);
    if (managed.error) return managed;
  }
  const privateSources = listPrivateSourceNames(organizationId, userId);
  if (privateSources.error) return privateSources;
  await Promise.all(privateSources.data.map((name) => disconnectSource({ organizationId, name })));
  const removed = deleteMemberRow(organizationId, memberId, userId);
  if (removed.error) return removed;
  const personal = ensurePersonalOrganization(userId);
  if (personal.error) return personal;
  const moved = moveSessionsOff(userId, organizationId);
  return moved.error ? moved : ok({ removed: true as const });
};
