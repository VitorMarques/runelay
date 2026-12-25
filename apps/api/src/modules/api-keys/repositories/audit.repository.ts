import { type AuditEventView, attemptSync, ok, type Page, type Result } from "@runelay/shared";
import { db } from "@/db/connection";
import { hiddenCall } from "@/modules/activity/repositories/activity.repository";
import { FIXED_MEMORY_PATHS, MEMORY_PATH } from "@/modules/api-keys/constants/audit.constants";
import type { AuditEventRow, AuditRecord } from "@/modules/api-keys/types/audit.types";
import { memoryVisibleTo } from "@/modules/memory-folders/utils/folder-access";

const SLUG_AND_REST = `substr(a.path, ${MEMORY_PATH.length + 1}) || '/'`;

const VISIBLE_PATH = `CASE WHEN a.path LIKE '${MEMORY_PATH}%'
    AND a.path NOT IN (${FIXED_MEMORY_PATHS.map((path) => `'${path}'`).join(", ")})
    AND NOT EXISTS (SELECT 1 FROM api_key_owners o
      WHERE o.organization_id = a.organization_id AND o.key_id = a.api_key_id AND o.user_id = $viewerId)
    AND NOT EXISTS (SELECT 1 FROM memories m WHERE m.organization_id = a.organization_id
      AND m.slug = substr(${SLUG_AND_REST}, 1, instr(${SLUG_AND_REST}, '/') - 1) AND ${memoryVisibleTo("m", "$viewerId")})
    THEN '${MEMORY_PATH}…' ELSE a.path END`;

const TIMELINE = `SELECT 'tool-' || t.id AS id, 'tool' AS kind, t.source || '.' || t.tool AS action, t.ok, t.duration_ms AS durationMs,
    NULL AS ip, t.created_at AS createdAt
  FROM tool_calls t WHERE t.organization_id = $organizationId AND t.api_key_id = $keyId
    AND NOT ${hiddenCall("t", "$viewerId")}
  UNION ALL
  SELECT 'http-' || a.id, 'http', a.method || ' ' || ${VISIBLE_PATH}, CASE WHEN a.status < 400 THEN 1 ELSE 0 END, NULL,
    a.ip, a.created_at
  FROM audit_events a WHERE a.organization_id = $organizationId AND a.api_key_id = $keyId`;

export const recordAuditEvent = ({ organizationId, apiKeyId, method, path, status, ip }: AuditRecord) =>
  attemptSync(
    () =>
      db
        .query(
          "INSERT INTO audit_events (organization_id, api_key_id, method, path, status, ip) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(organizationId, apiKeyId, method, path, status, ip),
    "STORAGE_FAILED",
  );

export const listKeyActivity = (
  organizationId: string,
  keyId: string,
  cursor: number,
  limit: number,
  viewerId: string | null = null,
): Result<Page<AuditEventView>> => {
  const result = attemptSync(() => {
    const params = { organizationId, keyId, viewerId };
    const total =
      db.query<{ total: number }, typeof params>(`SELECT COUNT(*) AS total FROM (${TIMELINE})`).get(params)?.total ?? 0;
    const rows = db
      .query<AuditEventRow, typeof params & { limit: number; cursor: number }>(
        `${TIMELINE} ORDER BY createdAt DESC LIMIT $limit OFFSET $cursor`,
      )
      .all({ ...params, limit, cursor });
    return { total, rows };
  }, "STORAGE_FAILED");
  if (result.error) return result;
  const { total, rows } = result.data;
  const next = cursor + rows.length;
  return ok({
    items: rows.map((row) => ({ ...row, ok: row.ok === 1 })),
    total,
    nextCursor: next < total ? next : null,
  });
};
