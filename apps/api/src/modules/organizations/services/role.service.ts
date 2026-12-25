import {
  BUILT_IN_ROLE_APPEARANCE,
  BUILT_IN_ROLE_PERMISSIONS,
  BUILT_IN_ROLES,
  type CreateRoleInput,
  DEFAULT_ROLE,
  DEFAULT_ROLE_COLOR,
  DEFAULT_ROLE_ICON,
  fail,
  isBuiltInRole,
  type OrganizationRole,
  OWNER_ROLE,
  ok,
  type Result,
  type RoleView,
  type TeamPermission,
  type UpdateRoleInput,
} from "@runelay/shared";
import {
  BUILT_IN_ROLE_LOCKED_MESSAGE,
  BUILT_IN_ROLE_NAMES,
  CUSTOM_ROLE_PREFIX,
  ROLE_ESCALATION_MESSAGE,
  ROLE_FOLDER_ESCALATION_MESSAGE,
  ROLE_MANAGE_FORBIDDEN_MESSAGE,
  ROLE_NAME_TAKEN_MESSAGE,
} from "@/modules/organizations/constants/role.constants";
import {
  countMembersByRole,
  deleteRoleRow,
  findRoleRow,
  insertRoleRow,
  listRoleRows,
  roleInUse,
  roleNameTaken,
  roleSeesHiddenFolder,
  updateRoleRow,
} from "@/modules/organizations/repositories/role.repository";
import {
  coversPermissions,
  ensurePermission,
  isUnrestricted,
  normalizePermissions,
  resolvePermissions,
} from "@/modules/organizations/services/permission.service";
import type { MemberAccess, ResolvedRole, RoleRow } from "@/modules/organizations/types/role.types";

const toView = ({ id, name, icon, color, permissions }: RoleRow, counts: Map<string, number>): RoleView => ({
  id,
  name,
  builtIn: false,
  isDefault: false,
  icon,
  color,
  permissions: resolvePermissions(id, permissions),
  memberCount: counts.get(id) ?? 0,
});

export const listRoles = (organizationId: string): Result<RoleView[]> => {
  const counts = countMembersByRole(organizationId);
  if (counts.error) return counts;
  const rows = listRoleRows(organizationId);
  if (rows.error) return rows;
  const builtIns = BUILT_IN_ROLES.map((id) => ({
    id,
    name: BUILT_IN_ROLE_NAMES[id],
    builtIn: true,
    isDefault: id === DEFAULT_ROLE,
    ...BUILT_IN_ROLE_APPEARANCE[id],
    permissions: [...BUILT_IN_ROLE_PERMISSIONS[id]],
    memberCount: counts.data.get(id) ?? 0,
  }));
  return ok([...builtIns, ...rows.data.map((row) => toView(row, counts.data))]);
};

export const resolveRole = (organizationId: string, id: OrganizationRole): Result<ResolvedRole> => {
  if (isBuiltInRole(id))
    return ok({ id, name: BUILT_IN_ROLE_NAMES[id], permissions: [...BUILT_IN_ROLE_PERMISSIONS[id]] });
  const row = findRoleRow(organizationId, id);
  if (row.error) return row;
  if (!row.data) return fail("ROLE_NOT_FOUND");
  return ok({ id, name: row.data.name, permissions: resolvePermissions(id, row.data.permissions) });
};

export const withinReach = (
  organizationId: string,
  access: MemberAccess,
  permissions: readonly TeamPermission[],
  roleIds: readonly OrganizationRole[],
): Result<null> => {
  if (!coversPermissions(access, permissions)) return fail("FORBIDDEN", ROLE_ESCALATION_MESSAGE);
  if (isUnrestricted(access)) return ok(null);
  for (const roleId of roleIds) {
    const hidden = roleSeesHiddenFolder(organizationId, roleId, access.role);
    if (hidden.error) return hidden;
    if (hidden.data) return fail("FORBIDDEN", ROLE_FOLDER_ESCALATION_MESSAGE);
  }
  return ok(null);
};

export const assignableRole = (
  organizationId: string,
  actorId: string,
  id: OrganizationRole,
  permission: TeamPermission,
  message: string,
): Result<ResolvedRole> => {
  const access = ensurePermission(organizationId, actorId, permission, message);
  if (access.error) return access;
  if (id === OWNER_ROLE) return fail("FORBIDDEN", BUILT_IN_ROLE_LOCKED_MESSAGE);
  const role = resolveRole(organizationId, id);
  if (role.error) return role;
  const reach = withinReach(organizationId, access.data, role.data.permissions, [id]);
  return reach.error ? reach : role;
};

const manageRoles = (organizationId: string, actorId: string) =>
  ensurePermission(organizationId, actorId, "roles.manage", ROLE_MANAGE_FORBIDDEN_MESSAGE);

const freeName = (organizationId: string, name: string, exceptId: string | null): Result<null> => {
  const taken = roleNameTaken(organizationId, name, exceptId);
  if (taken.error) return taken;
  const builtIn = Object.values(BUILT_IN_ROLE_NAMES).some((label) => label.toLowerCase() === name.toLowerCase());
  return taken.data || builtIn ? fail("ALREADY_EXISTS", ROLE_NAME_TAKEN_MESSAGE) : ok(null);
};

const editableRole = (organizationId: string, id: string): Result<RoleRow> => {
  if (isBuiltInRole(id)) return fail("FORBIDDEN", BUILT_IN_ROLE_LOCKED_MESSAGE);
  const row = findRoleRow(organizationId, id);
  if (row.error) return row;
  return row.data ? ok(row.data) : fail("ROLE_NOT_FOUND");
};

const findRoleView = (organizationId: string, id: string): Result<RoleView> => {
  const roles = listRoles(organizationId);
  if (roles.error) return roles;
  const role = roles.data.find((candidate) => candidate.id === id);
  return role ? ok(role) : fail("ROLE_NOT_FOUND");
};

export const createRole = async (
  organizationId: string,
  actorId: string,
  { name, permissions, icon = DEFAULT_ROLE_ICON, color = DEFAULT_ROLE_COLOR }: CreateRoleInput,
): Promise<Result<RoleView>> => {
  const access = manageRoles(organizationId, actorId);
  if (access.error) return access;
  const normalized = normalizePermissions(permissions);
  const reach = withinReach(organizationId, access.data, normalized, []);
  if (reach.error) return reach;
  const free = freeName(organizationId, name, null);
  if (free.error) return free;
  const id = `${CUSTOM_ROLE_PREFIX}${crypto.randomUUID().replaceAll("-", "")}`;
  const inserted = insertRoleRow(organizationId, { id, name, icon, color, permissions: normalized });
  return inserted.error ? inserted : findRoleView(organizationId, id);
};

export const updateRole = async (
  organizationId: string,
  actorId: string,
  id: string,
  input: UpdateRoleInput,
): Promise<Result<RoleView>> => {
  const access = manageRoles(organizationId, actorId);
  if (access.error) return access;
  const current = editableRole(organizationId, id);
  if (current.error) return current;
  const name = input.name ?? current.data.name;
  const stored = resolvePermissions(id, current.data.permissions);
  const permissions = input.permissions ? normalizePermissions(input.permissions) : stored;
  const reach = withinReach(organizationId, access.data, [...stored, ...permissions], [id]);
  if (reach.error) return reach;
  const free = name === current.data.name ? ok(null) : freeName(organizationId, name, id);
  if (free.error) return free;
  const updated = updateRoleRow(organizationId, id, {
    name,
    icon: input.icon ?? current.data.icon,
    color: input.color ?? current.data.color,
    permissions,
  });
  return updated.error ? updated : findRoleView(organizationId, id);
};

export const deleteRole = (organizationId: string, actorId: string, id: string): Result<{ deleted: true }> => {
  const access = manageRoles(organizationId, actorId);
  if (access.error) return access;
  const current = editableRole(organizationId, id);
  if (current.error) return current;
  const used = roleInUse(organizationId, id);
  if (used.error) return used;
  const fallback = used.data ? BUILT_IN_ROLE_PERMISSIONS[DEFAULT_ROLE] : [];
  const reach = withinReach(
    organizationId,
    access.data,
    [...resolvePermissions(id, current.data.permissions), ...fallback],
    used.data ? [id, DEFAULT_ROLE] : [id],
  );
  if (reach.error) return reach;
  const deleted = deleteRoleRow(organizationId, id);
  return deleted.error ? deleted : ok({ deleted: true as const });
};
