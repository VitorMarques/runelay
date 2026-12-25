import {
  type ActivityUsageGroup,
  type ActivityUsageInput,
  type ActivityUsageSort,
  type ActivityUsageView,
  attemptSync,
  ok,
  type Page,
  type Result,
} from "@runelay/shared";
import { db } from "@/db/connection";
import { CHARS_PER_TOKEN } from "@/modules/activity/constants/activity.constants";
import { dayBefore, hiddenCall, round } from "@/modules/activity/repositories/activity.repository";
import type { AgentOutputRecord, UsageGroupSql, UsageRow, UsageScope } from "@/modules/activity/types/activity.types";
import { likePattern } from "@/shared/utils/like-pattern";

export const recordAgentOutput = ({ organizationId, apiKeyId, userId, chars }: AgentOutputRecord) =>
  attemptSync(
    () =>
      db
        .query(
          `INSERT INTO agent_output_usage (organization_id, day, api_key_id, user_id, responses, chars)
           VALUES (?, ?, ?, ?, 1, ?)
           ON CONFLICT (organization_id, day, api_key_id, user_id)
           DO UPDATE SET responses = responses + 1, chars = chars + excluded.chars`,
        )
        .run(organizationId, dayBefore(Date.now(), 0), apiKeyId ?? "", userId ?? "", chars),
    "STORAGE_FAILED",
  );

const GROUPS: Record<ActivityUsageGroup, UsageGroupSql> = {
  agent: {
    callId: "api_key_id",
    outputId: "api_key_id",
    name: "k.name",
    image: "NULL",
    join: "LEFT JOIN apikey k ON k.id = e.entity AND k.referenceId = $organizationId",
  },
  member: {
    callId: "caller_user_id",
    outputId: "user_id",
    name: "u.name",
    image: "u.image",
    join: `LEFT JOIN member m ON m.userId = e.entity AND m.organizationId = $organizationId
      LEFT JOIN "user" u ON u.id = m.userId`,
  },
};

const SORT_ORDER: Record<ActivityUsageSort, string> = {
  calls: "calls DESC",
  errors: "errors * 1.0 / MAX(calls, 1) DESC, errors DESC",
  tokens: "estimatedTokens DESC",
  lastUsed: "lastUsedAt DESC",
};

const isOwn = (userColumn: string) =>
  `(${userColumn} = $viewerId OR api_key_id = $apiKeyId OR api_key_id IN (
     SELECT key_id FROM api_key_owners WHERE organization_id = $organizationId AND user_id = $viewerId))`;

const inScope = (userColumn: string) => `($seesEveryone = 1 OR ${isOwn(userColumn)})`;

const usageSql = (groupBy: ActivityUsageGroup) => {
  const { callId, outputId, name, image, join } = GROUPS[groupBy];
  return `WITH buckets AS MATERIALIZED (
      SELECT organization_id, folder_id, private_owner_id, source, tool, COALESCE(${callId}, '') AS entity,
        SUM(created_at >= $start) AS calls,
        SUM(created_at >= $start AND ok = 0) AS errors,
        SUM(created_at < $start) AS previous,
        MAX(CASE WHEN created_at >= $start THEN created_at END) AS lastUsedAt
      FROM tool_calls
      WHERE organization_id = $organizationId AND created_at >= $previousStart AND ${inScope("caller_user_id")}
      GROUP BY source, tool, entity, folder_id, private_owner_id
    ),
    visible AS (
      SELECT entity, SUM(calls) AS calls, SUM(errors) AS errors, SUM(previous) AS previous,
        MAX(lastUsedAt) AS lastUsedAt
      FROM buckets WHERE NOT ${hiddenCall("buckets", "$viewerId")} GROUP BY entity
    ),
    output AS (
      SELECT ${outputId} AS entity, (SUM(chars) + ${CHARS_PER_TOKEN - 1}) / ${CHARS_PER_TOKEN} AS estimatedTokens,
        MIN(COALESCE(${isOwn("user_id")}, 0)) AS own
      FROM agent_output_usage
      WHERE organization_id = $organizationId AND day >= $start AND ${inScope("user_id")}
      GROUP BY ${outputId}
    ),
    entities AS (SELECT entity FROM visible WHERE calls > 0 UNION SELECT entity FROM output),
    usage AS (
      SELECT e.entity AS id, ${name} AS name, ${image} AS image, COALESCE(v.calls, 0) AS calls,
        COALESCE(v.errors, 0) AS errors, COALESCE(v.previous, 0) AS previous,
        CASE WHEN v.calls > 0 OR o.own THEN o.estimatedTokens END AS estimatedTokens, v.lastUsedAt
      FROM entities e LEFT JOIN visible v ON v.entity = e.entity LEFT JOIN output o ON o.entity = e.entity
      ${join}
      WHERE $query IS NULL OR ${name} LIKE $query ESCAPE '\\'
    )`;
};

const toUsageView = ({ id, previous, total: _total, ...row }: UsageRow): ActivityUsageView => ({
  ...row,
  id: id || null,
  errorRate: row.calls ? round(row.errors / row.calls, 4) : 0,
  changePercent: previous ? round(((row.calls - previous) * 100) / previous, 1) : null,
});

export const listUsageRows = (
  { organizationId, viewerId, apiKeyId, seesEveryone }: UsageScope,
  { cursor, limit, days, groupBy, sort, query }: ActivityUsageInput,
): Result<Page<ActivityUsageView>> => {
  const result = attemptSync(() => {
    const now = Date.now();
    const params = {
      organizationId,
      viewerId,
      apiKeyId,
      seesEveryone: seesEveryone ? 1 : 0,
      start: dayBefore(now, days - 1),
      previousStart: dayBefore(now, days * 2 - 1),
      query: query ? likePattern(query) : null,
    };
    const page = db.query<UsageRow, typeof params & { limit: number; cursor: number }>(
      `${usageSql(groupBy)} SELECT id, name, image, calls, errors, previous, estimatedTokens, lastUsedAt,
         COUNT(*) OVER () AS total
       FROM usage ORDER BY ${SORT_ORDER[sort]}, calls DESC, id LIMIT $limit OFFSET $cursor`,
    );
    const rows = page.all({ ...params, limit, cursor });
    const [counted] = rows.length || !cursor ? rows : page.all({ ...params, limit: 1, cursor: 0 });
    return { total: counted?.total ?? 0, rows };
  }, "STORAGE_FAILED");
  if (result.error) return result;
  const { total, rows } = result.data;
  const next = cursor + rows.length;
  return ok({ items: rows.map(toUsageView), total, nextCursor: next < total ? next : null });
};
