import type { SQLQueryBindings } from "bun:sqlite";
import { attemptSync, type Result } from "@runelay/shared";
import { db } from "@/db/connection";
import { APPROVAL_SELECT } from "@/modules/policies/constants/policy.constants";
import type { ApprovalKey, ApprovalListFilter, ApprovalRow, NewApproval } from "@/modules/policies/types/policy.types";

type NamedBindings = Record<string, string | number | bigint | boolean | null>;

const KEY_WHERE = `organization_id = $organizationId AND source = $source AND tool = $tool AND args_hash = $argsHash
  AND requested_by IS $requestedBy`;

const keyParams = (key: ApprovalKey) => ({
  organizationId: key.organizationId,
  source: key.source,
  tool: key.tool,
  argsHash: key.argsHash,
  requestedBy: key.requestedBy,
});

export const expireStaleApprovals = (organizationId: string, now: string): Result<null> =>
  attemptSync(() => {
    db.query(
      `UPDATE tool_approvals SET status = 'expired'
       WHERE organization_id = ? AND status IN ('pending', 'approved') AND expires_at < ?`,
    ).run(organizationId, now);
    return null;
  }, "STORAGE_FAILED");

export const consumeApprovedCall = (key: ApprovalKey, now: string): Result<boolean> =>
  attemptSync(
    () =>
      db
        .query<null, NamedBindings>(
          `UPDATE tool_approvals SET status = 'used'
           WHERE organization_id = $organizationId AND status = 'approved' AND id = (
             SELECT id FROM tool_approvals WHERE ${KEY_WHERE} AND status = 'approved' AND expires_at >= $now
             ORDER BY decided_at LIMIT 1)`,
        )
        .run({ ...keyParams(key), now }).changes > 0,
    "STORAGE_FAILED",
  );

export const findOrCreatePendingApproval = (approval: NewApproval, now: string): Result<string> =>
  attemptSync(
    db.transaction(() => {
      const pending = db
        .query<{ id: string }, NamedBindings>(
          `SELECT id FROM tool_approvals WHERE ${KEY_WHERE} AND status = 'pending' AND expires_at >= $now
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get({ ...keyParams(approval), now });
      if (pending) return pending.id;
      db.query<null, SQLQueryBindings[]>(
        `INSERT INTO tool_approvals (organization_id, id, policy_id, source, tool, args, args_hash, requested_by,
           api_key_id, status, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      ).run(
        approval.organizationId,
        approval.id,
        approval.policyId,
        approval.source,
        approval.tool,
        approval.args,
        approval.argsHash,
        approval.requestedBy,
        approval.apiKeyId,
        approval.expiresAt,
        now,
      );
      return approval.id;
    }),
    "STORAGE_FAILED",
  );

const listWhere = (filter: ApprovalListFilter) => {
  const clauses = ["a.organization_id = $organizationId"];
  if (filter.status === "history") clauses.push("a.status <> 'pending'");
  else if (filter.status) clauses.push("a.status = $status");
  if (filter.onlyOwn) clauses.push("a.requested_by = $requestedBy");
  return clauses.join(" AND ");
};

export const listApprovalRows = (
  organizationId: string,
  filter: ApprovalListFilter,
): Result<{ rows: ApprovalRow[]; total: number }> =>
  attemptSync(() => {
    const where = listWhere(filter);
    const params: NamedBindings = {
      organizationId,
      ...(filter.status && filter.status !== "history" ? { status: filter.status } : {}),
      ...(filter.onlyOwn ? { requestedBy: filter.requestedBy } : {}),
    };
    const total =
      db
        .query<{ total: number }, NamedBindings>(`SELECT COUNT(*) AS total FROM tool_approvals a WHERE ${where}`)
        .get(params)?.total ?? 0;
    const rows = db
      .query<ApprovalRow, NamedBindings>(
        `${APPROVAL_SELECT} WHERE ${where} ORDER BY a.created_at DESC, a.id LIMIT $limit OFFSET $cursor`,
      )
      .all({ ...params, limit: filter.limit, cursor: filter.cursor });
    return { rows, total };
  }, "STORAGE_FAILED");

export const findApprovalRow = (organizationId: string, id: string): Result<ApprovalRow | null> =>
  attemptSync(
    () =>
      db
        .query<ApprovalRow, [string, string]>(`${APPROVAL_SELECT} WHERE a.organization_id = ? AND a.id = ?`)
        .get(organizationId, id),
    "STORAGE_FAILED",
  );

export const decideApprovalRow = (
  organizationId: string,
  id: string,
  decision: {
    status: "approved" | "denied";
    decidedBy: string;
    decidedByApiKeyId: string | null;
    reason: string | null;
    now: string;
    expiresAt: string | null;
  },
): Result<boolean> =>
  attemptSync(
    () =>
      db
        .query<null, SQLQueryBindings[]>(
          `UPDATE tool_approvals SET status = ?, decided_by = ?, decided_by_api_key_id = ?, decided_at = ?, reason = ?,
             expires_at = COALESCE(?, expires_at)
           WHERE organization_id = ? AND id = ? AND status = 'pending' AND expires_at >= ?`,
        )
        .run(
          decision.status,
          decision.decidedBy,
          decision.decidedByApiKeyId,
          decision.now,
          decision.reason,
          decision.expiresAt,
          organizationId,
          id,
          decision.now,
        ).changes > 0,
    "STORAGE_FAILED",
  );
