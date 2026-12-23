import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { translateError } from "@/lib/i18n";
import { toast } from "@/lib/toast";

const STATUS_KEY = ["desktop", "update"];
const STATUS_POLL_MS = 2000;

export const useDesktopUpdate = (enabled: boolean) => {
  const bridge = window.runelayDesktop;
  const queryClient = useQueryClient();
  const supported = Boolean(bridge?.getUpdateStatus && bridge.installUpdate);

  const { data: status } = useQuery({
    queryKey: STATUS_KEY,
    queryFn: async () => (await bridge?.getUpdateStatus?.()) ?? null,
    enabled: enabled && supported,
    refetchInterval: STATUS_POLL_MS,
  });

  const { mutate: install } = useMutation({
    mutationFn: async () => {
      const result = await bridge?.installUpdate?.();
      if (result?.error) throw new Error(result.error);
    },
    onError: (error) => toast(translateError(error), "error"),
    onSettled: () => queryClient.invalidateQueries({ queryKey: STATUS_KEY }),
  });

  return {
    supported,
    ready: status?.state === "ready",
    downloading: status?.state === "downloading",
    install,
  };
};
