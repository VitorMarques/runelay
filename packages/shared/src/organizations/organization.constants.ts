import type { MemoryFolderColor } from "../memories/memory-folder.types";

export const INVITE_TOKEN_HEADER = "x-runelay-invite";

export const ORGANIZATION_HEADER = "x-runelay-organization";

export const INVITE_PATH = "/invite";

export const TEAM_PERMISSIONS = [
  "members.invite",
  "members.manage",
  "roles.manage",
  "organization.settings",
  "connections.create",
  "connections.edit",
  "connections.delete",
  "connections.share",
  "connections.context",
  "connections.write",
  "memories.write",
  "memories.delete",
  "memories.pin",
  "folders.manage",
  "skills.write",
  "skills.delete",
  "apiKeys.manage",
  "policies.manage",
  "approvals.decide",
  "policies.agent",
  "approvals.agent",
] as const;

export type TeamPermission = (typeof TEAM_PERMISSIONS)[number];

export const SENSITIVE_PERMISSIONS: readonly TeamPermission[] = [
  "members.manage",
  "roles.manage",
  "organization.settings",
  "connections.delete",
  "connections.share",
  "connections.write",
  "memories.delete",
  "memories.pin",
  "skills.delete",
  "apiKeys.manage",
  "policies.manage",
  "approvals.decide",
  "policies.agent",
  "approvals.agent",
];

export const AGENT_GOVERNANCE_PERMISSIONS: readonly TeamPermission[] = ["policies.agent", "approvals.agent"];

export const TEAM_PERMISSION_GROUPS = [
  { id: "team", permissions: ["members.invite", "members.manage", "roles.manage", "organization.settings"] },
  {
    id: "connections",
    permissions: [
      "connections.create",
      "connections.edit",
      "connections.delete",
      "connections.share",
      "connections.context",
      "connections.write",
    ],
  },
  {
    id: "context",
    permissions: [
      "memories.write",
      "memories.delete",
      "memories.pin",
      "folders.manage",
      "skills.write",
      "skills.delete",
    ],
  },
  { id: "access", permissions: ["apiKeys.manage"] },
  {
    id: "governance",
    permissions: ["policies.manage", "approvals.decide", "policies.agent", "approvals.agent"],
  },
] as const satisfies readonly { id: string; permissions: readonly TeamPermission[] }[];

export const BUILT_IN_ROLES = ["owner", "admin", "member", "viewer"] as const;

export type BuiltInRole = (typeof BUILT_IN_ROLES)[number];

export const BUILT_IN_ROLE_PERMISSIONS: Record<BuiltInRole, readonly TeamPermission[]> = {
  owner: TEAM_PERMISSIONS,
  admin: TEAM_PERMISSIONS.filter((permission) => !AGENT_GOVERNANCE_PERMISSIONS.includes(permission)),
  member: [
    "connections.create",
    "connections.edit",
    "connections.context",
    "connections.write",
    "memories.write",
    "folders.manage",
    "skills.write",
  ],
  viewer: [],
};

export const ROLE_ICONS = [
  "shield",
  "crown",
  "star",
  "user",
  "users",
  "code",
  "briefcase",
  "rocket",
  "brain",
  "key",
  "wrench",
  "megaphone",
  "chart",
  "palette",
  "headset",
  "eye",
  "lightning",
  "globe",
  "book",
  "heart",
] as const;

export type RoleIcon = (typeof ROLE_ICONS)[number];

export const DEFAULT_ROLE_ICON: RoleIcon = "shield";

export const DEFAULT_ROLE_COLOR: MemoryFolderColor = "blue";

export const BUILT_IN_ROLE_APPEARANCE: Record<BuiltInRole, { icon: RoleIcon; color: MemoryFolderColor }> = {
  owner: { icon: "crown", color: "yellow" },
  admin: { icon: "shield", color: "purple" },
  member: { icon: "user", color: "gray" },
  viewer: { icon: "eye", color: "teal" },
};

export const DEFAULT_ROLE: BuiltInRole = "member";

export const OWNER_ROLE: BuiltInRole = "owner";

export const ROLE_NAME_MAX = 40;

export const INVITATION_LABEL_MAX = 120;

export const TEAM_ENTRY_STATUSES = ["all", "member", "invited"] as const;

export const isBuiltInRole = (id: string): id is BuiltInRole => (BUILT_IN_ROLES as readonly string[]).includes(id);
