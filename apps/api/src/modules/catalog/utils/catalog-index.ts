import { BUILT_IN_CATALOG, MULTI_SERVICE_GOOGLE } from "@/modules/catalog/constants/catalog.constants";
import type { CatalogSection } from "@/modules/catalog/types/catalog.types";
import { communitySections } from "@/modules/catalog/utils/community-catalog";
import { embedCommunityCatalog } from "@/modules/catalog/utils/community-embed" with { type: "macro" };
import { hashUrl } from "@/modules/sources/utils/url-hash";

const EMBEDDED_ENTRIES: unknown[] = embedCommunityCatalog();

const indexOf = (entries: readonly unknown[]) => {
  const sections: CatalogSection[] = [...BUILT_IN_CATALOG, ...communitySections(entries, BUILT_IN_CATALOG)];
  const byUrlHash = JSON.stringify(
    Object.fromEntries(
      [MULTI_SERVICE_GOOGLE, ...sections.flatMap((section) => section.items)].map((item) => [
        hashUrl(item.url),
        { icon: item.icon, auth: item.auth, tokenUrl: item.tokenUrl ?? null },
      ]),
    ),
  );
  return { sections, byUrlHash };
};

let current = indexOf(EMBEDDED_ENTRIES);

export const catalogSections = () => current.sections;

export const catalogByUrlHash = () => current.byUrlHash;

export const applyCommunityEntries = (entries: readonly unknown[] = EMBEDDED_ENTRIES) => {
  current = indexOf(entries);
};
