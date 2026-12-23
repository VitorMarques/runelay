import { type CommunityEntry, communityEntrySchema } from "@runelay/shared";
import type { CatalogEntry, CatalogSection } from "@/modules/catalog/types/catalog.types";

export interface CommunityFile {
  name: string;
  content: string | null;
}

export interface CommunityCatalog {
  entries: CommunityEntry[];
  records: Record<string, unknown>[];
  errors: string[];
}

export const normalizeCatalogUrl = (url: string) => url.trim().replace(/\/+$/, "").toLowerCase();

const takenBy = (items: readonly Pick<CatalogEntry, "id" | "url">[]) => ({
  ids: new Set(items.map((item) => item.id)),
  urls: new Set(items.map((item) => normalizeCatalogUrl(item.url))),
});

const parseJson = (content: string): { value: unknown } | null => {
  try {
    return { value: JSON.parse(content) };
  } catch {
    return null;
  }
};

export const validateCommunityFiles = (
  files: readonly CommunityFile[],
  builtIn: readonly CatalogSection[],
): CommunityCatalog => {
  const reserved = takenBy(builtIn.flatMap((section) => section.items));
  const communityUrls = new Map<string, string>();
  const errors: string[] = [];
  const accepted: { entry: CommunityEntry; record: Record<string, unknown> }[] = [];
  for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    const fail = (message: string) => errors.push(`${file.name}: ${message}`);
    if (!file.name.endsWith(".json")) {
      fail("only .json files belong in catalog/community");
      continue;
    }
    if (file.content === null) {
      fail("must be a regular file");
      continue;
    }
    const parsed = parseJson(file.content);
    if (!parsed) {
      fail("is not valid JSON");
      continue;
    }
    const result = communityEntrySchema.safeParse(parsed.value);
    if (!result.success) {
      for (const issue of result.error.issues) fail(`${issue.path.join(".") || "(root)"}: ${issue.message}`);
      continue;
    }
    const entry = result.data;
    const url = normalizeCatalogUrl(entry.url);
    const problems = [
      file.name !== `${entry.id}.json` && `file name must be ${entry.id}.json`,
      reserved.ids.has(entry.id) && `id "${entry.id}" is already used by a built-in connector`,
      reserved.urls.has(url) && `url ${entry.url} is already in the built-in catalog`,
      communityUrls.has(url) && `url ${entry.url} is already listed by ${communityUrls.get(url)}`,
    ].filter((problem) => typeof problem === "string");
    for (const problem of problems) fail(problem);
    if (problems.length > 0) continue;
    communityUrls.set(url, file.name);
    const { $schema: _schema, ...record } = parsed.value as Record<string, unknown>;
    accepted.push({ entry, record });
  }
  accepted.sort((a, b) => a.entry.id.localeCompare(b.entry.id));
  return {
    entries: accepted.map((item) => item.entry),
    records: accepted.map((item) => item.record),
    errors,
  };
};

const toCatalogEntry = (entry: CommunityEntry): CatalogEntry => ({
  id: entry.id,
  name: entry.name,
  description: entry.description["pt-BR"],
  url: entry.url,
  icon: entry.icon ?? null,
  auth: entry.auth,
  ...(entry.tokenUrl ? { tokenUrl: entry.tokenUrl } : {}),
});

const pickKnown = (candidate: unknown) =>
  candidate && typeof candidate === "object"
    ? Object.fromEntries(Object.entries(candidate).filter(([key]) => key in communityEntrySchema.shape))
    : candidate;

export const communitySections = (
  generated: readonly unknown[],
  builtIn: readonly CatalogSection[],
): CatalogSection[] => {
  const taken = takenBy(builtIn.flatMap((section) => section.items));
  const items: CatalogEntry[] = [];
  for (const candidate of generated) {
    const result = communityEntrySchema.safeParse(pickKnown(candidate));
    if (!result.success) continue;
    const url = normalizeCatalogUrl(result.data.url);
    if (taken.ids.has(result.data.id) || taken.urls.has(url)) continue;
    taken.ids.add(result.data.id);
    taken.urls.add(url);
    items.push(toCatalogEntry(result.data));
  }
  return items.length > 0 ? [{ id: "community", title: "Comunidade", items }] : [];
};
