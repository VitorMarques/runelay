import type { CreateRoleInput, RoleView, TeamEntryView } from "@runelay/shared";
import { DEFAULT_ROLE, DEFAULT_ROLE_COLOR, DEFAULT_ROLE_ICON } from "@runelay/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { translate, translateError } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { meQuery } from "@/modules/auth/api/session.api";
import { createRole, deleteRole, rolesQuery, updateRole } from "@/modules/teams/api/teams.api";
import { roleLabel } from "@/modules/teams/utils/role-label";
import { createStableKeys } from "@/modules/teams/utils/stable-keys";
import { useTeamCache } from "./use-team-cache";

export const DRAFT_ROLE_PREFIX = "draft-";

export const NEW_ROLE_ID = "new";

const ROLE_KEYS = createStableKeys();

export const roleKey = ROLE_KEYS.keyOf;

export const newDraftId = () => `${DRAFT_ROLE_PREFIX}${crypto.randomUUID()}`;

export const isDraftRole = (id: string) => id === NEW_ROLE_ID || id.startsWith(DRAFT_ROLE_PREFIX);

export interface SaveRoleInput extends CreateRoleInput {
  id: string | null;
  draftId?: string;
}

const useRolesCache = () => {
  const queryClient = useQueryClient();

  const patchRoles = async (change: (roles: RoleView[]) => RoleView[]) => {
    await queryClient.cancelQueries({ queryKey: rolesQuery.queryKey });
    const previous = queryClient.getQueryData(rolesQuery.queryKey);
    if (previous) queryClient.setQueryData(rolesQuery.queryKey, change(previous));
    return previous;
  };

  const replaceRole = (id: string, role: RoleView) =>
    queryClient.setQueryData(rolesQuery.queryKey, (roles) => roles?.map((item) => (item.id === id ? role : item)));

  const refreshMeIfHolding = (id: string) => {
    if (queryClient.getQueryData(meQuery.queryKey)?.organization.role === id)
      queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
  };

  return { queryClient, patchRoles, replaceRole, refreshMeIfHolding };
};

const renameRole = (entries: TeamEntryView[], id: string, role: string, roleName: string) =>
  entries.map((entry): TeamEntryView => (entry.role === id ? { ...entry, role, roleName } : entry));

export const useSaveRole = () => {
  const { queryClient, patchRoles, replaceRole, refreshMeIfHolding } = useRolesCache();
  const { patchTeam } = useTeamCache();

  return useMutation({
    mutationFn: ({ id, name, permissions, icon, color }: SaveRoleInput) =>
      id ? updateRole(id, { name, permissions, icon, color }) : createRole({ name, permissions, icon, color }),
    onMutate: async ({ id, draftId, name, permissions, icon, color }) => {
      const target = id ?? draftId ?? newDraftId();
      const roles = await patchRoles((items) =>
        id
          ? items.map((role) =>
              role.id === id
                ? { ...role, name, permissions, icon: icon ?? role.icon, color: color ?? role.color }
                : role,
            )
          : [
              ...items,
              {
                id: target,
                name,
                permissions,
                icon: icon ?? DEFAULT_ROLE_ICON,
                color: color ?? DEFAULT_ROLE_COLOR,
                builtIn: false,
                isDefault: false,
                memberCount: 0,
              },
            ],
      );
      return { roles, target };
    },
    onSuccess: (role, { id }, context) => {
      if (!id) ROLE_KEYS.alias(role.id, context.target);
      replaceRole(context.target, role);
      if (id) {
        patchTeam((entries) => renameRole(entries, id, id, role.name));
        refreshMeIfHolding(id);
      }
      toast(translate(id ? "teams.rolesPage.updated" : "teams.rolesPage.created", { name: role.name }));
    },
    onError: (error, _input, context) => {
      if (context?.roles) queryClient.setQueryData(rolesQuery.queryKey, context.roles);
      toast(translateError(error), "error");
    },
  });
};

export const useDeleteRole = () => {
  const { queryClient, patchRoles, refreshMeIfHolding } = useRolesCache();
  const { patchTeam, restoreTeam, refreshTeam } = useTeamCache();

  return useMutation({
    mutationFn: (role: RoleView) => deleteRole(role.id),
    onMutate: async (role) => {
      const roles = await patchRoles((items) =>
        items
          .filter((item) => item.id !== role.id)
          .map((item) =>
            item.id === DEFAULT_ROLE ? { ...item, memberCount: item.memberCount + role.memberCount } : item,
          ),
      );
      const fallbackName = roles?.find((item) => item.id === DEFAULT_ROLE)?.name ?? DEFAULT_ROLE;
      const team = await patchTeam((entries) => renameRole(entries, role.id, DEFAULT_ROLE, fallbackName));
      return { roles, team };
    },
    onSuccess: (_result, role) => {
      refreshMeIfHolding(role.id);
      refreshTeam();
      toast(translate("teams.rolesPage.deleted", { name: roleLabel(role.id, role.name) }));
    },
    onError: (error, _role, context) => {
      if (context?.roles) queryClient.setQueryData(rolesQuery.queryKey, context.roles);
      restoreTeam(context?.team);
      toast(translateError(error), "error");
    },
  });
};

export const NEW_ROLE: RoleView = {
  id: NEW_ROLE_ID,
  name: "",
  builtIn: false,
  isDefault: false,
  icon: DEFAULT_ROLE_ICON,
  color: DEFAULT_ROLE_COLOR,
  permissions: [],
  memberCount: 0,
};
