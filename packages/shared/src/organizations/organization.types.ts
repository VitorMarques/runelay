import type { z } from "zod";
import type { AuthUser } from "../auth/auth.types";
import type { BuiltInRole, RoleIcon, TeamPermission } from "./organization.constants";
import type {
  createInvitationSchema,
  createOrganizationSchema,
  createRoleSchema,
  listTeamQuerySchema,
  roleColorSchema,
  setActiveOrganizationSchema,
  teamEntryStatusSchema,
  updateMemberRoleSchema,
  updateOrganizationSchema,
  updateRoleSchema,
} from "./organization.schema";

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
export type SetActiveOrganizationInput = z.infer<typeof setActiveOrganizationSchema>;
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;
export type CreateRoleInput = z.infer<typeof createRoleSchema>;
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;
export type RoleColor = z.infer<typeof roleColorSchema>;
export type ListTeamQuery = z.infer<typeof listTeamQuerySchema>;
export type TeamEntryStatus = z.infer<typeof teamEntryStatusSchema>;

export type OrganizationRole = BuiltInRole | (string & {});

export interface RoleView {
  id: OrganizationRole;
  name: string;
  builtIn: boolean;
  isDefault: boolean;
  icon: RoleIcon;
  color: RoleColor;
  permissions: TeamPermission[];
  memberCount: number;
}

export interface OrganizationView {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  role: OrganizationRole;
}

export interface ActiveOrganizationView extends OrganizationView {
  permissions: TeamPermission[];
}

export interface MeView {
  user: AuthUser;
  organization: ActiveOrganizationView;
  organizations: OrganizationView[];
}

export interface MemberView {
  id: string;
  userId: string;
  name: string;
  email: string;
  image: string | null;
  role: OrganizationRole;
  roleName: string;
  createdAt: string;
}

export interface InvitationView {
  id: string;
  label: string | null;
  email: string | null;
  role: OrganizationRole;
  roleName: string;
  link: string;
  expiresAt: string;
  createdAt: string;
}

export type SignUpBlock = "email" | "organization";

export interface CreatedInvitationView extends InvitationView {
  signUpBlockedBy: SignUpBlock | null;
}

export interface InvitationPreviewView {
  organizationName: string;
  organizationLogo: string | null;
  email: string | null;
  role: OrganizationRole;
  roleName: string;
  expiresAt: string;
}

export type TeamEntryView = ({ kind: "member" } & MemberView) | ({ kind: "invite" } & InvitationView);
