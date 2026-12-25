import { attemptSync, DEFAULT_ROLE, ok, type Result } from "@runelay/shared";
import { db } from "@/db/connection";
import { BUILT_IN_ROLE_NAMES, UNRESTRICTED_ROLES } from "@/modules/organizations/constants/role.constants";
import type {
  CountedRoleRow,
  MemberAccessRow,
  NewRole,
  RoleFields,
  RoleRow,
} from "@/modules/organizations/types/role.types";
import { SQL_NOW } from "@/shared/constants/sql.constants";

const ROLE_COLUMNS = "id, name, icon, color, permissions";

export const roleNameColumn = (roleColumn: string, nameColumn: string) =>
  `COALESCE(${nameColumn}, CASE ${roleColumn} ${Object.entries(BUILT_IN_ROLE_NAMES)
    .map(([id, name]) => `WHEN '${id}' THEN '${name}'`)
    .join(" ")} ELSE '${BUILT_IN_ROLE_NAMES[DEFAULT_ROLE]}' END) AS roleName`;

export const listRoleRows = (organizationId: string): Result<RoleRow[]> =>
  attemptSync(
    () =>
      db
        .query<RoleRow, [string]>(
          `SELECT ${ROLE_COLUMNS} FROM organization_roles WHERE organization_id = ? ORDER BY created_at, name`,
        )
        .all(organizationId),
    "STORAGE_FAILED",
  );

export const countMembersByRole = (organizationId: string): Result<Map<string, number>> => {
  const rows = attemptSync(
    () =>
      db
        .query<{ role: string; total: number }, [string]>(
          "SELECT role, COUNT(*) AS total FROM member WHERE organizationId = ? GROUP BY role",
        )
        .all(organizationId),
    "STORAGE_FAILED",
  );
  return rows.error ? rows : ok(new Map(rows.data.map(({ role, total }) => [role, total])));
};

export const findRoleRow = (organizationId: string, id: string): Result<RoleRow | null> => {
  const row = attemptSync(
    () =>
      db
        .query<RoleRow, [string, string]>(
          `SELECT ${ROLE_COLUMNS} FROM organization_roles WHERE organization_id = ? AND id = ?`,
        )
        .get(organizationId, id),
    "STORAGE_FAILED",
  );
  return row.error ? row : ok(row.data);
};

export const countRoleRows = (organizationId: string, ids: string[]): Result<number> =>
  attemptSync(
    () =>
      db
        .query<{ total: number }, [string, string]>(
          `SELECT COUNT(*) AS total FROM organization_roles
           WHERE organization_id = ? AND id IN (SELECT value FROM json_each(?))`,
        )
        .get(organizationId, JSON.stringify(ids))?.total ?? 0,
    "STORAGE_FAILED",
  );

export const findCountedRoleRow = (organizationId: string, id: string): Result<CountedRoleRow | null> =>
  attemptSync(
    () =>
      db
        .query<CountedRoleRow, [string, string]>(
          `SELECT ${ROLE_COLUMNS},
             (SELECT COUNT(*) FROM member m WHERE m.organizationId = r.organization_id AND m.role = r.id) AS memberCount
           FROM organization_roles r WHERE r.organization_id = ? AND r.id = ?`,
        )
        .get(organizationId, id),
    "STORAGE_FAILED",
  );

export const roleNameTaken = (organizationId: string, name: string, exceptId: string | null): Result<boolean> => {
  const row = attemptSync(
    () =>
      db
        .query<{ id: string }, [string, string, string | null]>(
          "SELECT id FROM organization_roles WHERE organization_id = ? AND name = ? COLLATE NOCASE AND id IS NOT ?",
        )
        .get(organizationId, name, exceptId),
    "STORAGE_FAILED",
  );
  return row.error ? row : ok(row.data !== null);
};

export const insertRoleRow = (
  organizationId: string,
  { id, name, icon, color, permissions }: NewRole,
): Result<null> => {
  const inserted = attemptSync(
    () =>
      db
        .query(
          "INSERT INTO organization_roles (organization_id, id, name, icon, color, permissions) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(organizationId, id, name, icon, color, JSON.stringify(permissions)),
    "STORAGE_FAILED",
  );
  return inserted.error ? inserted : ok(null);
};

export const updateRoleRow = (
  organizationId: string,
  id: string,
  { name, icon, color, permissions }: RoleFields,
): Result<null> => {
  const updated = attemptSync(
    () =>
      db
        .query(
          `UPDATE organization_roles SET name = ?, icon = ?, color = ?, permissions = ?, updated_at = ${SQL_NOW}
           WHERE organization_id = ? AND id = ?`,
        )
        .run(name, icon, color, JSON.stringify(permissions), organizationId, id),
    "STORAGE_FAILED",
  );
  return updated.error ? updated : ok(null);
};

export const roleInUse = (organizationId: string, id: string): Result<boolean> => {
  const row = attemptSync(
    () =>
      db
        .query<{ used: 0 | 1 }, [string, string]>(
          `SELECT EXISTS (SELECT 1 FROM member WHERE organizationId = ?1 AND role = ?2)
             OR EXISTS (
               SELECT 1 FROM organization_invites
               WHERE organization_id = ?1 AND role = ?2 AND revoked_at IS NULL AND expires_at > ${SQL_NOW}
             ) AS used`,
        )
        .get(organizationId, id),
    "STORAGE_FAILED",
  );
  return row.error ? row : ok(row.data?.used === 1);
};

export const roleSeesHiddenFolder = (
  organizationId: string,
  roleId: string,
  actorRole: string | null,
): Result<boolean> =>
  attemptSync(
    () =>
      db
        .query(
          `SELECT 1 FROM memory_folders f WHERE f.organization_id = ?1 AND f.role_ids IS NOT NULL
             AND (?4 OR EXISTS (SELECT 1 FROM json_each(f.role_ids) WHERE value = ?2))
             AND NOT EXISTS (SELECT 1 FROM json_each(f.role_ids) WHERE value = ?3) LIMIT 1`,
        )
        .get(organizationId, roleId, actorRole, (UNRESTRICTED_ROLES as readonly string[]).includes(roleId) ? 1 : 0) !==
      null,
    "STORAGE_FAILED",
  );

export const deleteRoleRow = (organizationId: string, id: string): Result<null> =>
  attemptSync(
    db.transaction(() => {
      db.query("UPDATE member SET role = ? WHERE organizationId = ? AND role = ?").run(
        DEFAULT_ROLE,
        organizationId,
        id,
      );
      db.query("UPDATE organization_invites SET role = ? WHERE organization_id = ? AND role = ?").run(
        DEFAULT_ROLE,
        organizationId,
        id,
      );
      db.query(
        `UPDATE memory_folders SET role_ids = (
           SELECT json_group_array(value) FROM json_each(memory_folders.role_ids) WHERE value <> ?2)
         WHERE organization_id = ?1 AND EXISTS (SELECT 1 FROM json_each(memory_folders.role_ids) WHERE value = ?2)`,
      ).run(organizationId, id);
      db.query("DELETE FROM organization_roles WHERE organization_id = ? AND id = ?").run(organizationId, id);
      return null;
    }),
    "STORAGE_FAILED",
  );

export const findMemberAccessRow = (organizationId: string, userId: string): Result<MemberAccessRow | null> => {
  const row = attemptSync(
    () =>
      db
        .query<MemberAccessRow, [string, string]>(
          `SELECT m.role, r.permissions FROM member m
           LEFT JOIN organization_roles r ON r.organization_id = m.organizationId AND r.id = m.role
           WHERE m.organizationId = ? AND m.userId = ?`,
        )
        .get(organizationId, userId),
    "STORAGE_FAILED",
  );
  return row.error ? row : ok(row.data);
};
