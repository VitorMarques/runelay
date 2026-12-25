import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { translate, translateError } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { meQuery } from "@/modules/auth/api/session.api";
import { useResetOrganizationData } from "@/modules/organizations/hooks/use-switch-organization";
import { acceptInvitation } from "@/modules/teams/api/teams.api";

export const useAcceptInvitation = (token: string) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const reset = useResetOrganizationData();

  return useMutation({
    mutationFn: () => acceptInvitation(token),
    onSuccess: async (me) => {
      queryClient.setQueryData(meQuery.queryKey, me);
      await navigate({ to: "/overview" });
      await reset(me);
      toast(translate("teams.invite.joined", { name: me.organization.name }));
    },
    onError: (error) => toast(translateError(error), "error"),
  });
};
