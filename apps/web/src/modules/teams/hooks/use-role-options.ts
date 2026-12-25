import { OWNER_ROLE } from "@runelay/shared";
import { useQuery } from "@tanstack/react-query";
import type { SelectOption } from "@/components/ui/form/select";
import { useT } from "@/lib/i18n";
import { rolesQuery } from "@/modules/teams/api/teams.api";
import { permissionSummary, roleLabel } from "@/modules/teams/utils/role-label";
import { usePermissions } from "./use-can";

export const useRoleOptions = (): SelectOption<string>[] => {
  const t = useT();
  const mine = usePermissions();
  const { data: roles = [] } = useQuery(rolesQuery);

  return roles
    .filter((role) => role.id !== OWNER_ROLE)
    .map((role) => ({
      value: role.id,
      label: roleLabel(role.id, role.name, t),
      description: permissionSummary(role.permissions.length, t),
      disabled: !role.permissions.every((permission) => mine.includes(permission)),
    }));
};
