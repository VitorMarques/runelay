import type { SQLQueryBindings } from "bun:sqlite";
import {
  attemptSync,
  type CreateMemoryFolderInput,
  type MemoryFolderView,
  type Result,
  type UpdateMemoryFolderInput,
} from "@runelay/shared";
import { db } from "@/db/connection";
import {
  FOLDER_LIST_SQL,
  FOLDER_ROW_COLUMNS,
  FOLDER_VIEW_SELECT,
} from "@/modules/memory-folders/constants/memory-folder.constants";
import type { MemoryFolderRow, MemoryFolderViewRow } from "@/modules/memory-folders/types/memory-folder.types";
import { effectiveRoleIds, folderVisibleTo } from "@/modules/memory-folders/utils/folder-access";
import { SQL_NOW } from "@/shared/constants/sql.constants";

const toView = ({ roleIds, ...row }: MemoryFolderViewRow): MemoryFolderView => ({
  ...row,
  roleIds: roleIds === null ? null : (JSON.parse(roleIds) as string[]),
});

export const readFolders = (organizationId: string, viewerId: string | null): MemoryFolderView[] =>
  db.query<MemoryFolderViewRow, (string | null)[]>(FOLDER_LIST_SQL).all(viewerId, organizationId, viewerId).map(toView);

export const listFolders = (organizationId: string, viewerId: string | null = null): Result<MemoryFolderView[]> =>
  attemptSync(() => readFolders(organizationId, viewerId), "STORAGE_FAILED");

export const findFolderView = (
  organizationId: string,
  id: string,
  viewerId: string | null = null,
): Result<MemoryFolderView | null> =>
  attemptSync(() => {
    const row = db
      .query<MemoryFolderViewRow, (string | null)[]>(
        `${FOLDER_VIEW_SELECT} WHERE f.organization_id = ? AND f.id = ? AND ${folderVisibleTo("f")}`,
      )
      .get(viewerId, organizationId, id, viewerId);
    return row && toView(row);
  }, "STORAGE_FAILED");

export const findFolderByRef = (
  organizationId: string,
  ref: string,
  viewerId: string | null = null,
): Result<MemoryFolderRow | null> =>
  attemptSync(
    () =>
      db
        .query<MemoryFolderRow, (string | null)[]>(
          `SELECT ${FOLDER_ROW_COLUMNS} FROM memory_folders f
           WHERE f.organization_id = ?1 AND (f.id = ?2 OR f.name = ?2 COLLATE NOCASE)
             AND ${folderVisibleTo("f", "?3")}
           ORDER BY f.id = ?2 DESC, f.parent_id IS NOT NULL, f.position LIMIT 1`,
        )
        .get(organizationId, ref, viewerId),
    "STORAGE_FAILED",
  );

export const findFolder = (
  organizationId: string,
  id: string,
  viewerId: string | null = null,
): Result<MemoryFolderRow | null> =>
  attemptSync(
    () =>
      db
        .query<MemoryFolderRow, (string | null)[]>(
          `SELECT ${FOLDER_ROW_COLUMNS} FROM memory_folders f WHERE f.organization_id = ? AND f.id = ?
             AND ${folderVisibleTo("f")}`,
        )
        .get(organizationId, id, viewerId),
    "STORAGE_FAILED",
  );

export const describeFolderSlot = (
  organizationId: string,
  id: string,
  parentId: string | null,
  name: string,
): Result<{ taken: boolean; children: number }> =>
  attemptSync(
    () => ({
      taken:
        db
          .query(
            `SELECT 1 FROM memory_folders WHERE organization_id = ? AND COALESCE(parent_id, '') = ?
               AND name = ? COLLATE NOCASE AND id <> ?`,
          )
          .get(organizationId, parentId ?? "", name, id) !== null,
      children:
        db
          .query<{ total: number }, string[]>(
            "SELECT COUNT(*) AS total FROM memory_folders WHERE organization_id = ? AND parent_id = ?",
          )
          .get(organizationId, id)?.total ?? 0,
    }),
    "STORAGE_FAILED",
  );

export const insertFolder = (
  organizationId: string,
  id: string,
  { name, color, parentId, position }: CreateMemoryFolderInput,
  roleIds: string[] | null = null,
): Result<null> =>
  attemptSync(() => {
    db.query(
      `INSERT INTO memory_folders (organization_id, id, name, color, parent_id, role_ids, position)
       VALUES (?1, ?2, ?3, ?4, ?5, ?7, COALESCE(?6, (SELECT COALESCE(MAX(position) + 1, 0) FROM memory_folders
         WHERE organization_id = ?1 AND COALESCE(parent_id, '') = COALESCE(?5, ''))))`,
    ).run(organizationId, id, name, color, parentId ?? null, position ?? null, roleIds && JSON.stringify(roleIds));
    return null;
  }, "STORAGE_FAILED");

export const updateFolderRow = (
  organizationId: string,
  id: string,
  { name, color, parentId, position }: UpdateMemoryFolderInput,
): Result<null> =>
  attemptSync(() => {
    db.query<null, SQLQueryBindings[]>(
      `UPDATE memory_folders SET name = COALESCE(?1, name), color = COALESCE(?2, color),
         role_ids = CASE WHEN ?4 IS NOT NULL THEN NULL WHEN ?3 THEN ${effectiveRoleIds("memory_folders")}
           ELSE role_ids END,
         parent_id = CASE WHEN ?3 THEN ?4 ELSE parent_id END, position = COALESCE(?5, position), updated_at = ${SQL_NOW}
       WHERE organization_id = ?6 AND id = ?7`,
    ).run(
      name ?? null,
      color ?? null,
      parentId === undefined ? 0 : 1,
      parentId ?? null,
      position ?? null,
      organizationId,
      id,
    );
    return null;
  }, "STORAGE_FAILED");

export const updateFolderRoles = (organizationId: string, id: string, roleIds: string[] | null): Result<null> =>
  attemptSync(() => {
    db.query(
      `UPDATE memory_folders SET role_ids = ?, updated_at = ${SQL_NOW} WHERE organization_id = ? AND id = ?`,
    ).run(roleIds && JSON.stringify(roleIds), organizationId, id);
    return null;
  }, "STORAGE_FAILED");

export const deleteFolderRow = (
  organizationId: string,
  id: string,
  contentsTo: string | null = null,
): Result<boolean> =>
  attemptSync(
    db.transaction(() => {
      const folder = db
        .query<{ name: string }, string[]>("SELECT name FROM memory_folders WHERE organization_id = ? AND id = ?")
        .get(organizationId, id);
      if (!folder) return false;
      db.query("UPDATE memories SET folder_id = ? WHERE organization_id = ? AND folder_id = ?").run(
        contentsTo,
        organizationId,
        id,
      );
      if (contentsTo)
        db.query("UPDATE tool_calls SET folder_id = ? WHERE organization_id = ? AND folder_id = ?").run(
          contentsTo,
          organizationId,
          id,
        );
      db.query(
        `UPDATE memory_folders SET name = ?3 || ' / ' || name WHERE organization_id = ?1 AND parent_id = ?2
           AND EXISTS (SELECT 1 FROM memory_folders r WHERE r.organization_id = ?1 AND r.parent_id IS NULL
             AND r.name = memory_folders.name COLLATE NOCASE)`,
      ).run(organizationId, id, folder.name);
      db.query("UPDATE memory_folders SET parent_id = NULL WHERE organization_id = ? AND parent_id = ?").run(
        organizationId,
        id,
      );
      db.query("DELETE FROM memory_folders WHERE organization_id = ? AND id = ?").run(organizationId, id);
      return true;
    }),
    "STORAGE_FAILED",
  );
