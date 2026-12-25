import {
  type ActivityCallsInput,
  type ActivityCallView,
  type ActivitySummaryView,
  attemptSync,
  ok,
  type Page,
  type RankedCountView,
  type RecentUsageView,
  type Result,
} from "@runelay/shared";
import { db } from "@/db/connection";
import { DAY_MS, RANKING_LIMIT, RESERVED_SOURCES } from "@/modules/activity/constants/activity.constants";
import type {
  ActivityBucketRow,
  OnboardingRow,
  ToolCallRecord,
  TrackedItem,
} from "@/modules/activity/types/activity.types";
import { inHiddenFolder, memoryVisibleTo } from "@/modules/memory-folders/utils/folder-access";
import { likePattern } from "@/shared/utils/like-pattern";

const TRACKED_ITEM_SQL: Record<string, string> = {
  [RESERVED_SOURCES.memories]: `SELECT CASE WHEN owner_user_id IS NULL THEN folder_id END AS folderId,
    owner_user_id AS privateOwnerId FROM memories WHERE organization_id = ? AND slug = ?`,
  [RESERVED_SOURCES.skills]: `SELECT NULL AS folderId, owner_user_id AS privateOwnerId FROM skills
    WHERE organization_id = ? AND slug = ?`,
};

export const trackedItemOf = (organizationId: string, source: string, tool: string): TrackedItem | null => {
  const sql = TRACKED_ITEM_SQL[source];
  if (!sql) return null;
  const item = attemptSync(
    () => db.query<TrackedItem, [string, string]>(sql).get(organizationId, tool),
    "STORAGE_FAILED",
  );
  return item.data;
};

export const releasePrivateCalls = (
  organizationId: string,
  source: "memories" | "skills",
  slugs: string[],
  ownerId: string | null,
) =>
  db
    .query(
      `UPDATE tool_calls SET private_owner_id = NULL
       WHERE organization_id = ? AND source = ? AND private_owner_id = ? AND tool IN (SELECT value FROM json_each(?))`,
    )
    .run(organizationId, source, ownerId, JSON.stringify(slugs));

export const recordToolCall = ({
  organizationId,
  apiKeyId,
  callerUserId,
  source,
  tool,
  itemBefore = null,
  ok,
  cached,
  durationMs,
}: ToolCallRecord) =>
  attemptSync(() => {
    const itemNow = trackedItemOf(organizationId, source, tool);
    return db
      .query(
        `INSERT INTO tool_calls (organization_id, api_key_id, caller_user_id, source, tool, ok, cached, duration_ms,
           folder_id, private_owner_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        organizationId,
        apiKeyId,
        callerUserId,
        source,
        tool,
        ok ? 1 : 0,
        cached ? 1 : null,
        Math.round(durationMs),
        itemNow?.folderId ?? itemBefore?.folderId ?? null,
        (itemNow ?? itemBefore)?.privateOwnerId ?? null,
      );
  }, "STORAGE_FAILED");

const RESERVED_SQL = Object.values(RESERVED_SOURCES)
  .map((source) => `'${source}'`)
  .join(", ");

const ownedByOther = (table: string, alias: string, column: string, viewer: string) =>
  `EXISTS (SELECT 1 FROM ${table} owned WHERE owned.organization_id = ${alias}.organization_id
     AND owned.${column} = ${alias}.${column === "name" ? "source" : "tool"}
     AND owned.owner_user_id IS NOT NULL AND owned.owner_user_id IS NOT ${viewer})`;

export const hiddenCall = (alias: string, viewer: string) =>
  `((${alias}.private_owner_id IS NOT NULL AND ${alias}.private_owner_id IS NOT ${viewer})
    OR (${alias}.source = '${RESERVED_SOURCES.memories}' AND (${inHiddenFolder(alias, viewer)}
      OR EXISTS (SELECT 1 FROM memories owned WHERE owned.organization_id = ${alias}.organization_id
        AND owned.slug = ${alias}.tool AND NOT ${memoryVisibleTo("owned", viewer)})))
    OR (${alias}.source = '${RESERVED_SOURCES.skills}' AND ${ownedByOther("skills", alias, "slug", viewer)})
    OR (${alias}.source NOT IN (${RESERVED_SQL}) AND ${ownedByOther("sources", alias, "name", viewer)}))`;

const RESERVED_NAMES: string[] = Object.values(RESERVED_SOURCES);

const KIND_OF: Record<string, string> = {
  [RESERVED_SOURCES.skills]: "skills",
  [RESERVED_SOURCES.memories]: "memories",
  [RESERVED_SOURCES.runelay]: "search",
};

const isContext = ({ source }: ActivityBucketRow) => RESERVED_NAMES.includes(source);

const sumOf = (rows: ActivityBucketRow[], field: "calls" | "errors" | "durationMs") =>
  rows.reduce((total, row) => total + row[field], 0);

export const round = (value: number, digits = 0) => {
  const factor = 10 ** digits;
  return (Math.sign(value) * Math.round(Math.abs(value) * factor)) / factor;
};

const byName = (a: { name: string }, b: { name: string }) => (a.name < b.name ? -1 : 1);

const rank = (rows: ActivityBucketRow[], nameOf: (row: ActivityBucketRow) => string): RankedCountView[] => {
  const total = sumOf(rows, "calls");
  return [...Map.groupBy(rows, nameOf)]
    .map(([name, group]) => ({ name, calls: sumOf(group, "calls") }))
    .sort((a, b) => b.calls - a.calls || byName(a, b))
    .slice(0, RANKING_LIMIT)
    .map(({ name, calls }) => ({ name, calls, share: round(calls / total, 4) }));
};

const recentUsage = (rows: ActivityBucketRow[], source: string): RecentUsageView[] =>
  [
    ...Map.groupBy(
      rows.filter((row) => row.source === source),
      ({ tool }) => tool,
    ),
  ]
    .map(([name, group]) => ({
      name,
      calls: sumOf(group, "calls"),
      lastUsedAt:
        group
          .map((row) => row.lastUsedAt)
          .sort()
          .at(-1) ?? "",
    }))
    .sort((a, b) => (a.lastUsedAt === b.lastUsedAt ? byName(a, b) : a.lastUsedAt < b.lastUsedAt ? 1 : -1))
    .slice(0, RANKING_LIMIT);

export const dayBefore = (now: number, days: number) => new Date(now - days * DAY_MS).toISOString().slice(0, 10);

export const summarizeActivity = (
  organizationId: string,
  days: number,
  viewerId: string | null = null,
): Result<ActivitySummaryView> =>
  attemptSync(() => {
    const now = Date.now();
    const start = dayBefore(now, days - 1);
    const rows = db
      .query<ActivityBucketRow, [string, string, string | null]>(
        `WITH buckets AS MATERIALIZED (
           SELECT organization_id, folder_id, private_owner_id, substr(created_at, 1, 10) AS day, source, tool,
             COUNT(*) AS calls, SUM(ok = 0) AS errors, SUM(duration_ms) AS durationMs, MAX(created_at) AS lastUsedAt
           FROM tool_calls WHERE organization_id = ?1 AND created_at >= ?2
           GROUP BY day, source, tool, folder_id, private_owner_id
         )
         SELECT day, source, tool, calls, errors, durationMs, lastUsedAt FROM buckets
         WHERE NOT ${hiddenCall("buckets", "?3")}`,
      )
      .all(organizationId, dayBefore(now, days * 2 - 1), viewerId);
    const current = rows.filter(({ day }) => day >= start);
    const connectors = current.filter((row) => !isContext(row));
    const calls = sumOf(current, "calls");
    const errors = sumOf(current, "errors");
    const previous = sumOf(rows, "calls") - calls;
    const byDay = Map.groupBy(current, ({ day }) => day);
    return {
      days,
      calls,
      errors,
      errorRate: calls ? round(errors / calls, 4) : 0,
      changePercent: previous ? round(((calls - previous) * 100) / previous, 1) : null,
      averageMs: calls ? round(sumOf(current, "durationMs") / calls) : null,
      daily: Array.from({ length: days }, (_, index) => {
        const day = dayBefore(now, days - 1 - index);
        const group = byDay.get(day) ?? [];
        return {
          day,
          calls: sumOf(group, "calls"),
          context: sumOf(group.filter(isContext), "calls"),
          errors: sumOf(group, "errors"),
        };
      }),
      bySource: rank(connectors, ({ source }) => source),
      topTools: rank(connectors, ({ source, tool }) => `${source}.${tool}`),
      byKind: rank(current, ({ source }) => KIND_OF[source] ?? "connectors"),
      recentSkills: recentUsage(current, RESERVED_SOURCES.skills),
      recentMemories: recentUsage(current, RESERVED_SOURCES.memories),
    };
  }, "STORAGE_FAILED");

export const findOnboardingProgress = (organizationId: string): Result<OnboardingRow | null> =>
  attemptSync(
    () =>
      db
        .query<OnboardingRow, [string]>(
          `SELECT source, api_key, agent, source + api_key + agent AS completed FROM (SELECT
             EXISTS (SELECT 1 FROM sources WHERE organization_id = ?1) AS source,
             EXISTS (SELECT 1 FROM apikey WHERE referenceId = ?1) AS api_key,
             EXISTS (SELECT 1 FROM tool_calls WHERE organization_id = ?1) AS agent)`,
        )
        .get(organizationId),
    "STORAGE_FAILED",
  );

const CALLS_FILTER = `FROM tool_calls t LEFT JOIN apikey k ON k.id = t.api_key_id
  WHERE t.organization_id = $organizationId
    AND ($keyId IS NULL OR t.api_key_id = $keyId)
    AND ($source IS NULL OR t.source = $source)
    AND ($status IS NULL OR t.ok = $status)
    AND ($query IS NULL OR t.tool LIKE $query ESCAPE '\\' OR t.source LIKE $query ESCAPE '\\')
    AND NOT ${hiddenCall("t", "$viewerId")}`;

export const listActivityCalls = (
  organizationId: string,
  { cursor, limit, keyId, source, status, query }: ActivityCallsInput,
  viewerId: string | null = null,
): Result<Page<ActivityCallView>> => {
  const result = attemptSync(() => {
    const params = {
      organizationId,
      viewerId,
      keyId: keyId ?? null,
      source: source ?? null,
      status: status === undefined ? null : status === "ok" ? 1 : 0,
      query: query ? likePattern(query) : null,
    };
    const rows = db
      .query<
        Omit<ActivityCallView, "ok" | "cached"> & { ok: 0 | 1; cached: 1 | null },
        typeof params & { limit: number; cursor: number }
      >(
        `SELECT t.id, t.source, t.tool, t.ok, t.cached, t.duration_ms AS durationMs, t.created_at AS createdAt,
           t.api_key_id AS keyId, k.name AS keyName
         ${CALLS_FILTER} ORDER BY t.created_at DESC, t.id DESC LIMIT $limit OFFSET $cursor`,
      )
      .all({ ...params, limit, cursor });
    if (rows.length < limit && (cursor === 0 || rows.length > 0)) return { total: cursor + rows.length, rows };
    const total =
      db.query<{ total: number }, typeof params>(`SELECT COUNT(*) AS total ${CALLS_FILTER}`).get(params)?.total ?? 0;
    return { total, rows };
  }, "STORAGE_FAILED");
  if (result.error) return result;
  const { total, rows } = result.data;
  const next = cursor + rows.length;
  return ok({
    items: rows.map((row) => ({ ...row, ok: row.ok === 1, cached: row.cached === 1 })),
    total,
    nextCursor: next < total ? next : null,
  });
};
