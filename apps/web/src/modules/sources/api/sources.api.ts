import type {
  BulkSourceContextInput,
  BulkSourceVisibilityInput,
  BulkUpdateView,
  CreateSourceInput,
  ImportSourcesInput,
  ImportView,
  OAuthStartView,
  SourceAuthDetectionView,
  SourceStatus,
  SourcesSummaryView,
  SourceToolsView,
  SourceView,
  ToolAccess,
  UpdateSourceInput,
} from "@runelay/shared";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

export const sourcesQuery = queryOptions({
  queryKey: ["sources"],
  queryFn: () => api.get<SourceView[]>("/sources"),
});

export const sourcesByStatusQuery = (status: SourceStatus) =>
  queryOptions({
    queryKey: ["sources", { status }],
    queryFn: () => api.get<SourceView[]>(`/sources?status=${status}`),
  });

export const needsAuthQuery = sourcesByStatusQuery("needs_auth");

export const sourcesSummaryQuery = queryOptions({
  queryKey: ["sources", "summary"],
  queryFn: () => api.get<SourcesSummaryView>("/sources/summary"),
});

export const sourceQuery = (name: string) =>
  queryOptions({
    queryKey: ["sources", name],
    queryFn: () => api.get<SourceView>(`/sources/${encodeURIComponent(name)}`),
  });

export interface SourceToolsFilter {
  query?: string;
  access?: ToolAccess;
}

export const sourceToolsKey = (name: string) => ["sources", name, "tools"];

export const sourceToolsQuery = (name: string, { query, access }: SourceToolsFilter) =>
  infiniteQueryOptions({
    queryKey: [...sourceToolsKey(name), { query, access }],
    queryFn: ({ pageParam }) =>
      api.get<SourceToolsView>(
        `/sources/${encodeURIComponent(name)}/tools?${new URLSearchParams({
          ...(query ? { query } : {}),
          ...(access ? { access } : {}),
          cursor: String(pageParam),
        })}`,
      ),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextCursor,
    staleTime: 60_000,
  });

export const sourceAuthQuery = (url: string) =>
  queryOptions({
    queryKey: ["source-auth", url],
    queryFn: () => api.post<SourceAuthDetectionView>("/sources/detect-auth", { url }),
    enabled: URL.canParse(url) && /^https?:\/\//.test(url),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

export const createSource = (input: CreateSourceInput) => api.post<SourceView>("/sources", input);

export const updateSource = (name: string, input: UpdateSourceInput) =>
  api.patch<SourceView>(`/sources/${encodeURIComponent(name)}`, input);

export const deleteSource = (name: string) => api.delete<null>(`/sources/${encodeURIComponent(name)}`);

export const testSource = (name: string) => api.post<SourceView>(`/sources/${encodeURIComponent(name)}/test`);

export const addSourceAccount = (source: string, name: string) =>
  api.post<SourceView>(`/sources/${encodeURIComponent(source)}/accounts`, { name });

export const startSourceOAuth = (name: string) =>
  api.post<OAuthStartView>(`/sources/${encodeURIComponent(name)}/oauth`);

export const importSources = (input: ImportSourcesInput) => api.post<ImportView>("/sources/import", input);

export const updateSourcesVisibility = (input: BulkSourceVisibilityInput) =>
  api.patch<BulkUpdateView>("/sources/bulk/visibility", input);

export const updateSourcesContext = (input: BulkSourceContextInput) =>
  api.post<BulkUpdateView>("/sources/bulk/context", input);
