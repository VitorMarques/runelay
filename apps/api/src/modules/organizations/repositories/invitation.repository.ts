import { attemptSync, fail, ok, type Result } from "@runelay/shared";
import { db } from "@/db/connection";
import { roleNameColumn } from "@/modules/organizations/repositories/role.repository";
import type { InvitationRow, InviteLookupRow, NewInvite } from "@/modules/organizations/types/team.types";
import { SQL_NOW } from "@/shared/constants/sql.constants";

const ROLE_NAME = roleNameColumn("i.role", "r.name");

const ROLE_JOIN = "LEFT JOIN organization_roles r ON r.organization_id = i.organization_id AND r.id = i.role";

const INVITATION_COLUMNS = `i.id, i.label, i.email, i.role, ${ROLE_NAME}, i.expires_at AS expiresAt, i.created_at AS createdAt`;

export const insertInvite = (
  { id, tokenHash, organizationId, role, createdBy, expiresAt, label, email }: NewInvite,
  roleName: string,
): Result<InvitationRow> => {
  const row = attemptSync(
    () =>
      db
        .query<
          Omit<InvitationRow, "roleName">,
          [string, string, string, string, string, string, string | null, string | null]
        >(
          `INSERT INTO organization_invites (id, token_hash, organization_id, role, created_by, expires_at, label, email)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           RETURNING id, label, email, role, expires_at AS expiresAt, created_at AS createdAt`,
        )
        .get(id, tokenHash, organizationId, role, createdBy, expiresAt, label, email),
    "STORAGE_FAILED",
  );
  if (row.error) return row;
  return row.data ? ok({ ...row.data, roleName }) : fail("STORAGE_FAILED");
};

export const listActiveInvites = (organizationId: string): Result<InvitationRow[]> =>
  attemptSync(
    () =>
      db
        .query<InvitationRow, [string]>(
          `SELECT ${INVITATION_COLUMNS} FROM organization_invites i ${ROLE_JOIN}
           WHERE i.organization_id = ? AND i.revoked_at IS NULL AND i.expires_at > ${SQL_NOW}
           ORDER BY i.created_at DESC`,
        )
        .all(organizationId),
    "STORAGE_FAILED",
  );

export const revokeInvite = (organizationId: string, id: string): Result<boolean> =>
  attemptSync(
    () =>
      db
        .query(
          `UPDATE organization_invites SET revoked_at = ${SQL_NOW}
           WHERE organization_id = ? AND id = ? AND revoked_at IS NULL`,
        )
        .run(organizationId, id).changes > 0,
    "STORAGE_FAILED",
  );

export const findInviteByHash = (tokenHash: string): Result<InviteLookupRow | null> => {
  const row = attemptSync(
    () =>
      db
        .query<InviteLookupRow, [string]>(
          `SELECT i.organization_id AS organizationId, i.role, ${ROLE_NAME}, i.expires_at AS expiresAt,
             i.email, i.created_by AS createdBy,
             o.name AS organizationName, o.logo AS organizationLogo, i.expires_at > ${SQL_NOW} AS active
           FROM organization_invites i JOIN organization o ON o.id = i.organization_id ${ROLE_JOIN}
           WHERE i.token_hash = ? AND i.revoked_at IS NULL`,
        )
        .get(tokenHash),
    "STORAGE_FAILED",
  );
  return row.error ? row : ok(row.data);
};

export const redeemInvite = (tokenHash: string, join: () => Result<null>): Result<boolean> =>
  attemptSync(
    db.transaction(() => {
      const consumed =
        db
          .query(
            `UPDATE organization_invites SET revoked_at = ${SQL_NOW}
             WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ${SQL_NOW}`,
          )
          .run(tokenHash).changes > 0;
      if (!consumed) return false;
      const joined = join();
      if (joined.error) throw new Error(joined.error.message);
      return true;
    }),
    "STORAGE_FAILED",
  );
