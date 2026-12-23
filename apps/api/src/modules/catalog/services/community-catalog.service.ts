import { env } from "@/config/env";
import {
  COMMUNITY_CATALOG_SETTING_KEY,
  COMMUNITY_CATALOG_TIMEOUT_MS,
  COMMUNITY_CATALOG_TTL_MS,
  COMMUNITY_CATALOG_URL,
} from "@/modules/catalog/constants/community.constants";
import { applyCommunityEntries } from "@/modules/catalog/utils/catalog-index";
import { findSetting, storeSetting } from "@/modules/system/repositories/settings.repository";

let checkedAt: number | null = null;
let refreshing: Promise<void> | null = null;

export const resetCommunityCatalog = () => {
  checkedAt = null;
  refreshing = null;
  applyCommunityEntries();
};

const parseEntries = (text: string): unknown[] | null => {
  try {
    const entries = JSON.parse(text);
    return Array.isArray(entries) ? entries : null;
  } catch {
    return null;
  }
};

const fetchEntries = async (): Promise<unknown[] | null> => {
  try {
    const response = await fetch(COMMUNITY_CATALOG_URL, {
      headers: { accept: "application/json", "user-agent": "runelay" },
      signal: AbortSignal.timeout(COMMUNITY_CATALOG_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: { entries?: unknown } | null } | null;
    const entries = body?.data?.entries;
    return Array.isArray(entries) ? entries : null;
  } catch {
    return null;
  }
};

const refresh = async () => {
  const entries = await fetchEntries();
  checkedAt = Date.now();
  if (!entries) return;
  applyCommunityEntries(entries);
  storeSetting(COMMUNITY_CATALOG_SETTING_KEY, JSON.stringify(entries));
};

export const refreshCommunityCatalog = async () => {
  if (!env.RUNELAY_COMMUNITY_CATALOG) return;
  if (checkedAt !== null && Date.now() - checkedAt < COMMUNITY_CATALOG_TTL_MS) return;
  refreshing ??= refresh().finally(() => {
    refreshing = null;
  });
  await refreshing;
};

export const startCommunityCatalog = () => {
  if (!env.RUNELAY_COMMUNITY_CATALOG) return;
  const stored = findSetting(COMMUNITY_CATALOG_SETTING_KEY).data;
  const entries = stored ? parseEntries(stored) : null;
  if (entries) applyCommunityEntries(entries);
  void refreshCommunityCatalog();
};
