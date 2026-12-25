import type { MeView } from "@runelay/shared";
import type { QueryClient } from "@tanstack/react-query";
import { ME_QUERY_KEY } from "@/lib/query-client";

export const watchActiveOrganization = (queryClient: QueryClient, onChange: (me: MeView) => void) => {
  let activeId: string | undefined;

  return queryClient.getQueryCache().subscribe((event) => {
    if (event.query.queryKey[0] !== ME_QUERY_KEY[0]) return;
    if (event.type === "removed") {
      activeId = undefined;
      return;
    }
    if (event.type !== "updated" || event.action.type !== "success") return;
    const me = queryClient.getQueryData<MeView>(ME_QUERY_KEY);
    if (!me) return;
    const changed = activeId !== undefined && activeId !== me.organization.id;
    activeId = me.organization.id;
    if (changed && !event.action.manual) onChange(me);
  });
};
