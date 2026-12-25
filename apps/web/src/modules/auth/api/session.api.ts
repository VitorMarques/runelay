import type { MeView, SetupStatusView } from "@runelay/shared";
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { ME_QUERY_KEY } from "@/lib/query-client";

export const fetchMe = () => api.get<MeView>("/me");

export const meQuery = queryOptions({
  queryKey: ME_QUERY_KEY,
  queryFn: fetchMe,
  staleTime: Number.POSITIVE_INFINITY,
  refetchOnWindowFocus: "always",
});

export const setupStatusQuery = queryOptions({
  queryKey: ["setup-status"],
  queryFn: () => api.get<SetupStatusView>("/setup"),
  staleTime: 0,
});
