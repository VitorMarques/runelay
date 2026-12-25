import type { MeView, OrganizationView } from "@runelay/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { translate, translateError } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { meQuery } from "@/modules/auth/api/session.api";
import { setActiveOrganization } from "@/modules/organizations/api/organizations.api";

export const useResetOrganizationData = () => {
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();

  return async (me: MeView) => {
    await queryClient.cancelQueries({ queryKey: meQuery.queryKey });
    queryClient.setQueryData(meQuery.queryKey, me);
    await queryClient.resetQueries({ predicate: (query) => query.queryKey[0] !== "me" });
    await router.invalidate();
    navigate({ to: "/overview" });
  };
};

export const useSwitchOrganization = () => {
  const queryClient = useQueryClient();
  const reset = useResetOrganizationData();

  return useMutation({
    mutationFn: (organization: OrganizationView) => setActiveOrganization({ organizationId: organization.id }),
    onMutate: async (organization) => {
      await queryClient.cancelQueries({ queryKey: meQuery.queryKey });
      const previous = queryClient.getQueryData(meQuery.queryKey);
      if (previous)
        queryClient.setQueryData(meQuery.queryKey, { ...previous, organization: { ...organization, permissions: [] } });
      return previous;
    },
    onSuccess: async (me) => {
      await reset(me);
      toast(translate("organizations.switcher.switched", { name: me.organization.name }));
    },
    onError: (error, _organization, previous) => {
      if (previous) queryClient.setQueryData(meQuery.queryKey, previous);
      toast(translateError(error), "error");
    },
  });
};
