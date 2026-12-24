import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { FadeIn } from "@/components/ui/display/fade-in";
import { PageHeader } from "@/components/ui/display/page-header";
import { SearchField } from "@/components/ui/form/search-field";
import { useT } from "@/lib/i18n";
import { type RawSearch, searchEnum, searchString, searchValidator } from "@/lib/search-params";
import { catalogQuery } from "@/modules/catalog/api/catalog.api";
import { AddConnectorMenu } from "@/modules/catalog/components/add-connector-menu";
import { CatalogView } from "@/modules/catalog/components/catalog-view";
import { InstalledView } from "@/modules/catalog/components/installed-view";
import { RefreshSourcesButton } from "@/modules/catalog/components/refresh-sources-button";
import { CONNECTOR_TITLE } from "@/modules/catalog/constants/catalog.constants";
import { sourcesQuery } from "@/modules/sources/api/sources.api";

const validateSearch = searchValidator((search: RawSearch) => ({
  tab: searchEnum(["catalog", "installed"], search.tab),
  query: searchString(search.query),
}));

export const Route = createFileRoute("/_app/connectors/")({
  validateSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps: { tab = "catalog", query = "" } }) => {
    if (tab === "catalog") void context.queryClient.prefetchQuery(catalogQuery(query));
    else void context.queryClient.prefetchQuery(sourcesQuery);
  },
  component: ConnectorsPage,
});

function ConnectorsPage() {
  const t = useT();
  const { tab = "catalog", query = "" } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });

  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title={t(CONNECTOR_TITLE[tab])}
        description={t("catalog.description")}
        actions={
          <div className="flex items-center gap-2">
            <RefreshSourcesButton />
            <AddConnectorMenu />
          </div>
        }
      />
      {tab === "catalog" && (
        <SearchField
          value={query}
          placeholder={t("catalog.search")}
          onSearch={(value) => navigate({ search: (prev) => ({ ...prev, query: value || undefined }), replace: true })}
        />
      )}
      <FadeIn key={tab}>{tab === "catalog" ? <CatalogView query={query} /> : <InstalledView />}</FadeIn>
    </section>
  );
}
