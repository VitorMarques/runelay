import {
  AGENT_GOVERNANCE_PERMISSIONS,
  attemptSync,
  BUILT_IN_ROLE_PERMISSIONS,
  DEFAULT_ROLE,
  fail,
  isBuiltInRole,
  type OrganizationRole,
  ok,
  type Result,
  TEAM_PERMISSIONS,
  type TeamPermission,
} from "@runelay/shared";
import { ROLE_FORBIDDEN_MESSAGE, UNRESTRICTED_ROLES } from "@/modules/organizations/constants/role.constants";
import { findMemberAccessRow } from "@/modules/organizations/repositories/role.repository";
import type { MemberAccess } from "@/modules/organizations/types/role.types";

export const normalizePermissions = (permissions: readonly string[]): TeamPermission[] =>
  TEAM_PERMISSIONS.filter((permission) => permissions.includes(permission));

export const resolvePermissions = (role: OrganizationRole, stored: string | null): TeamPermission[] => {
  if (isBuiltInRole(role)) return [...BUILT_IN_ROLE_PERMISSIONS[role]];
  if (stored === null) return [...BUILT_IN_ROLE_PERMISSIONS[DEFAULT_ROLE]];
  const parsed = attemptSync((): unknown => JSON.parse(stored), "INVALID_INPUT");
  return Array.isArray(parsed.data) ? normalizePermissions(parsed.data) : [];
};

export const accessOf = (organizationId: string, userId: string | null): Result<MemberAccess> => {
  if (!userId) return ok({ role: null, permissions: [] });
  const row = findMemberAccessRow(organizationId, userId);
  if (row.error) return row;
  if (!row.data) return ok({ role: null, permissions: [] });
  return ok({ role: row.data.role, permissions: resolvePermissions(row.data.role, row.data.permissions) });
};

export const permissionsOf = (organizationId: string, userId: string | null): Result<TeamPermission[]> => {
  const access = accessOf(organizationId, userId);
  return access.error ? access : ok(access.data.permissions);
};

export const can = (organizationId: string, userId: string | null, permission: TeamPermission): Result<boolean> => {
  const permissions = permissionsOf(organizationId, userId);
  return permissions.error ? permissions : ok(permissions.data.includes(permission));
};

export const ensurePermission = (
  organizationId: string,
  userId: string | null,
  permission: TeamPermission,
  message = ROLE_FORBIDDEN_MESSAGE,
): Result<MemberAccess> => {
  const access = accessOf(organizationId, userId);
  if (access.error) return access;
  return access.data.permissions.includes(permission) ? access : fail("FORBIDDEN", message);
};

export const isUnrestricted = ({ role }: MemberAccess) =>
  role !== null && (UNRESTRICTED_ROLES as readonly string[]).includes(role);

export const coversPermissions = (access: MemberAccess, permissions: readonly TeamPermission[]) =>
  access.role === "owner" ||
  permissions.every(
    (permission) =>
      access.permissions.includes(permission) ||
      (isUnrestricted(access) && !AGENT_GOVERNANCE_PERMISSIONS.includes(permission)),
  );
