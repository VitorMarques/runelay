import { type CatalogView, fail, ok, type Result, type SourceConfig, type SourceView } from "@runelay/shared";
import { refreshCommunityCatalog } from "@/modules/catalog/services/community-catalog.service";
import type { CatalogEntry, CatalogInstallOptions } from "@/modules/catalog/types/catalog.types";
import { catalogSections } from "@/modules/catalog/utils/catalog-index";
import { brokerEnabled } from "@/modules/oauth/utils/oauth-broker";
import { listInstalledByUrlHash } from "@/modules/sources/repositories/source.repository";
import { createSource } from "@/modules/sources/services/source.service";
import type { SourceActor } from "@/modules/sources/types/source-policy.types";
import { hashUrl } from "@/modules/sources/utils/url-hash";
import { foldText } from "@/shared/utils/fold-text";

export const listCatalog = async (organizationId: string, query?: string): Promise<Result<CatalogView>> => {
  const refreshed = refreshCommunityCatalog();
  if (query) await refreshed;
  const terms = foldText(query ?? "")
    .split(/\s+/)
    .filter(Boolean);
  const sections = catalogSections()
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        const haystack = foldText(`${item.id} ${item.name} ${item.description}`);
        return terms.every((term) => haystack.includes(term));
      }),
    }))
    .filter((section) => section.items.length > 0);
  const installed = listInstalledByUrlHash(
    organizationId,
    sections.flatMap((section) => section.items.map((item) => hashUrl(item.url))),
  );
  if (installed.error) return installed;
  const installedByHash = new Map(installed.data.map((row) => [row.urlHash, row]));
  return ok({
    sections: sections.map((section) => ({
      ...section,
      items: section.items.map((item) => {
        const source = installedByHash.get(hashUrl(item.url));
        return {
          ...item,
          tokenUrl: item.tokenUrl ?? null,
          featured: item.featured ?? false,
          installed: Boolean(source),
          sourceName: source?.name ?? null,
          status: source?.status ?? null,
        };
      }),
    })),
  });
};

const configOf = (item: CatalogEntry, { token, services }: CatalogInstallOptions): SourceConfig =>
  item.googleService
    ? { kind: "google", services: [...new Set(services ?? [item.googleService])] }
    : { kind: "mcp", url: item.url, headers: token ? { Authorization: `Bearer ${token}` } : {} };

const findItem = (id: string) =>
  catalogSections()
    .flatMap((section) => section.items)
    .find((candidate) => candidate.id === id);

export const installCatalogItem = async (
  organizationId: string,
  id: string,
  actor: SourceActor,
  options: CatalogInstallOptions = {},
): Promise<Result<SourceView>> => {
  let item = findItem(id);
  if (!item) {
    await refreshCommunityCatalog();
    item = findItem(id);
  }
  if (!item) return fail("CATALOG_ITEM_NOT_FOUND");
  return createSource(organizationId, { name: options.name ?? item.id, config: configOf(item, options) }, actor, {
    createOnly: options.name !== undefined,
    oauth: item.broker && !options.token && brokerEnabled() ? { broker: item.broker } : undefined,
  });
};
