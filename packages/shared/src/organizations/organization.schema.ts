import { z } from "zod";
import { profileImageSchema } from "../auth/auth.schema";
import { memoryFolderColorSchema } from "../memories/memory-folder.schema";
import {
  DEFAULT_ROLE,
  INVITATION_LABEL_MAX,
  OWNER_ROLE,
  ROLE_ICONS,
  ROLE_NAME_MAX,
  TEAM_ENTRY_STATUSES,
  TEAM_PERMISSIONS,
} from "./organization.constants";

export const organizationSlugSchema = z
  .string()
  .trim()
  .min(2)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use letras minúsculas, números e hífen");

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(1).max(80),
  slug: organizationSlugSchema,
});

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    logo: profileImageSchema,
  })
  .partial();

export const setActiveOrganizationSchema = z.object({
  organizationId: z.string().min(1),
});

export const teamPermissionSchema = z.enum(TEAM_PERMISSIONS);

export const roleIdSchema = z.string().trim().min(1).max(64);

const assignableRoleSchema = roleIdSchema.refine((id) => id !== OWNER_ROLE, "O cargo de dono não pode ser atribuído.");

const invitationLabelSchema = z
  .string()
  .trim()
  .max(INVITATION_LABEL_MAX)
  .refine(
    (label) => !label.includes("@") || z.email().safeParse(label).success,
    "Corrija o e-mail ou use um nome sem @",
  );

export const createInvitationSchema = z.object({
  role: assignableRoleSchema.default(DEFAULT_ROLE),
  label: invitationLabelSchema.optional(),
  email: z.string().trim().toLowerCase().pipe(z.email()).optional(),
});

export const teamEntryStatusSchema = z.enum(TEAM_ENTRY_STATUSES);

export const listTeamQuerySchema = z.object({
  query: z.string().trim().max(INVITATION_LABEL_MAX).optional(),
  status: teamEntryStatusSchema.default("all"),
});

export const updateMemberRoleSchema = z.object({
  role: assignableRoleSchema,
});

export const roleNameSchema = z.string().trim().min(1).max(ROLE_NAME_MAX);

export const rolePermissionsSchema = z.array(teamPermissionSchema).max(TEAM_PERMISSIONS.length * 2);

export const roleIconSchema = z.enum(ROLE_ICONS);

export const roleColorSchema = memoryFolderColorSchema;

export const createRoleSchema = z.object({
  name: roleNameSchema,
  permissions: rolePermissionsSchema,
  icon: roleIconSchema.optional(),
  color: roleColorSchema.optional(),
});

export const updateRoleSchema = createRoleSchema
  .partial()
  .refine((body) => Object.keys(body).length > 0, "Envie ao menos um campo");
