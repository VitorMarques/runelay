import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ListSkeleton } from "@/components/ui/display/list-skeleton";
import { RouteError } from "@/components/ui/display/route-error";
import { finishOAuthTab } from "@/lib/oauth-tab";
import { type RawSearch, searchEnum, searchString, searchValidator } from "@/lib/search-params";
import { sourceQuery, sourceToolsQuery } from "@/modules/sources/api/sources.api";
import { SourceDetail } from "@/modules/sources/components/source-detail";

const validateSearch = searchValidator((search: RawSearch) => ({
  oauth: searchEnum(["done"], search.oauth),
  oauth_error: searchString(search.oauth_error),
  query: searchString(search.query),
  access: searchEnum(["read", "write"], search.access),
}));

export const Route = createFileRoute("/_app/connectors/$name")({
  validateSearch,
  beforeLoad: ({ params, search }) => {
    if (search.oauth) finishOAuthTab({ name: params.name, error: search.oauth_error });
  },
  loaderDeps: ({ search: { query, access } }) => ({ query, access }),
  loader: async ({ context, params, deps }) => {
    const source = await context.queryClient.ensureQueryData(sourceQuery(params.name));
    if (source.enabled && source.status === "ok")
      void context.queryClient.prefetchInfiniteQuery(sourceToolsQuery(params.name, deps));
  },
  pendingComponent: ListSkeleton,
  errorComponent: RouteError,
  component: ConnectorPage,
});

function ConnectorPage() {
  const { name } = Route.useParams();
  const { oauth_error: oauthError, query, access } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: source } = useSuspenseQuery(sourceQuery(name));
  return (
    <SourceDetail
      key={name}
      source={source}
      oauthError={oauthError}
      filter={{ query, access }}
      onFilterChange={(next) => navigate({ search: (prev) => ({ ...prev, ...next }), replace: true })}
    />
  );
}
