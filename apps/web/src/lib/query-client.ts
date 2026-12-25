import { QueryClient } from "@tanstack/react-query";

export const ME_QUERY_KEY = ["me"] as const;

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 10_000, retry: false } },
});
