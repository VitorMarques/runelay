import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { authClient } from "@/lib/auth-client";
import { translateError } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { translateAuthError } from "@/modules/auth/utils/translate-auth-error";

export const useChangeInviteAccount = (token: string) => {
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();

  return useMutation({
    mutationFn: async () => {
      const { error } = await authClient.signOut();
      if (error) throw new Error(translateAuthError(error.message));
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "invitation-preview" });
      await navigate({ to: "/invite", search: { token, mode: "signin" }, replace: true });
      await router.invalidate();
    },
    onError: (error) => toast(translateError(error), "error"),
  });
};
