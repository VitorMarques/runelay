import type { MemberView, MeView } from "@runelay/shared";
import { useMutation } from "@tanstack/react-query";
import { translate, translateError } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { fetchMe } from "@/modules/auth/api/session.api";
import { useResetOrganizationData } from "@/modules/organizations/hooks/use-switch-organization";
import { removeMember, rolesQuery, updateMemberRole } from "@/modules/teams/api/teams.api";
import { roleInlineLabel } from "@/modules/teams/utils/role-label";
import { type TeamSnapshot, useTeamCache } from "./use-team-cache";

export const useMemberActions = (member: MemberView, me: MeView) => {
  const { queryClient, patchTeam, restoreTeam } = useTeamCache();
  const resetOrganization = useResetOrganizationData();

  const rollback = (error: Error, snapshot: TeamSnapshot | undefined) => {
    restoreTeam(snapshot);
    toast(translateError(error), "error");
  };

  const changeRole = useMutation({
    mutationFn: (role: string) => updateMemberRole(member.id, { role }),
    onMutate: (role) => {
      const roleName = queryClient.getQueryData(rolesQuery.queryKey)?.find((item) => item.id === role)?.name ?? role;
      return patchTeam((entries) =>
        entries.map((entry) =>
          entry.kind === "member" && entry.id === member.id ? { ...entry, role, roleName } : entry,
        ),
      );
    },
    onSuccess: (updated) =>
      toast(
        translate("teams.members.roleChanged", {
          name: updated.name,
          role: roleInlineLabel(updated.role, updated.roleName),
        }),
      ),
    onError: (error, _role, snapshot) => rollback(error, snapshot),
    onSettled: () => queryClient.invalidateQueries({ queryKey: rolesQuery.queryKey }),
  });

  const remove = useMutation({
    mutationFn: () => removeMember(member.id),
    onMutate: () =>
      patchTeam((entries) => entries.filter((entry) => !(entry.kind === "member" && entry.id === member.id))),
    onSuccess: () => toast(translate("teams.members.removed", { name: member.name })),
    onError: (error, _input, snapshot) => rollback(error, snapshot),
    onSettled: () => queryClient.invalidateQueries({ queryKey: rolesQuery.queryKey }),
  });

  const leave = useMutation({
    mutationFn: async () => {
      await removeMember(member.id);
      return fetchMe();
    },
    onSuccess: async (next) => {
      await resetOrganization(next);
      toast(translate("teams.members.left", { name: me.organization.name }));
    },
    onError: (error) => toast(translateError(error), "error"),
  });

  return { changeRole, remove, leave };
};
