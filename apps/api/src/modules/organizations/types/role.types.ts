import type { OrganizationRole, RoleColor, RoleIcon, TeamPermission } from "@runelay/shared";

export interface RoleRow {
  id: string;
  name: string;
  icon: RoleIcon;
  color: RoleColor;
  permissions: string;
}

export interface CountedRoleRow extends RoleRow {
  memberCount: number;
}

export interface RoleFields {
  name: string;
  icon: RoleIcon;
  color: RoleColor;
  permissions: TeamPermission[];
}

export interface NewRole extends RoleFields {
  id: string;
}

export interface MemberAccessRow {
  role: OrganizationRole;
  permissions: string | null;
}

export interface MemberAccess {
  role: OrganizationRole | null;
  permissions: TeamPermission[];
}

export interface ResolvedRole {
  id: OrganizationRole;
  name: string;
  permissions: TeamPermission[];
}
