import type { SQLQueryBindings } from "bun:sqlite";
import {
  attemptSync,
  type BulkMemoryFolderInput,
  type CreateMemoryInput,
  fail,
  type ImportedMemoryInput,
  type ImportResultView,
  type ListMemoriesInput,
  MEMORY_FOLDER_NONE,
  type MemoryGraphEdgeView,
  type MemoryGraphView,
  type MemoryHealthView,
  type MemoryListItemView,
  type MemoryRefView,
  type MemoryVersionView,
  type MemoryView,
  ok,
  type Page,
  type Result,
  type UpdateMemoryInput,
} from "@runelay/shared";
import { env } from "@/config/env";
import { db } from "@/db/connection";
import { releasePrivateCalls } from "@/modules/activity/repositories/activity.repository";
import {
  MEMORY_GRAPH_EDGES,
  MEMORY_LIST_COLUMNS,
  MEMORY_REF_COLUMNS,
  MEMORY_SEARCH_MATCH_DELETE_LIMIT,
} from "@/modules/memories/constants/memory.constants";
import type {
  AccessChange,
  MemoryContent,
  MemoryDetailRow,
  MemoryGraphNodeRow,
  MemoryListRow,
  RemovedMemoryRow,
  StoredMemoryRow,
} from "@/modules/memories/types/memory.types";
import { parseLinks } from "@/modules/memories/utils/parse-links";
import { readFolders } from "@/modules/memory-folders/repositories/memory-folder.repository";
import {
  effectiveRoleIds,
  folderVisibleTo,
  inHiddenFolder,
  memoryVisibleTo,
} from "@/modules/memory-folders/utils/folder-access";
import { QUOTA_MESSAGES } from "@/shared/constants/quota.constants";
import { SQL_NOW } from "@/shared/constants/sql.constants";
import { quotasEnabled, withinQuota } from "@/shared/quota";
import { ftsSlugMatch, toFtsQuery } from "@/shared/utils/fts-query";
import { pageOf } from "@/shared/utils/page";
import { isStoredNewer } from "@/shared/utils/stored-newer";
import { ownerFor } from "@/shared/utils/visibility";

const deleteSearchRow = (organizationId: string, slug: string) => {
  db.query("DELETE FROM memories_fts WHERE memories_fts MATCH ? AND organization_id = ? AND slug = ?").run(
    ftsSlugMatch(slug),
    organizationId,
    slug,
  );
};

const syncDerived = (
  organizationId: string,
  { slug, name, description, body }: MemoryContent,
  alreadyStored = true,
) => {
  db.query("DELETE FROM memory_links WHERE organization_id = ? AND from_slug = ?").run(organizationId, slug);
  const insertLink = db.query(
    "INSERT OR IGNORE INTO memory_links (organization_id, from_slug, to_slug) VALUES (?, ?, ?)",
  );
  for (const target of parseLinks(body, slug)) insertLink.run(organizationId, slug, target);
  if (alreadyStored) deleteSearchRow(organizationId, slug);
  db.query("INSERT INTO memories_fts (slug, name, description, body, organization_id) VALUES (?, ?, ?, ?, ?)").run(
    slug,
    name,
    description,
    body,
    organizationId,
  );
};

const isSameMemory = (stored: StoredMemoryRow, memory: ImportedMemoryInput) =>
  stored.name === memory.name &&
  stored.description === memory.description &&
  stored.type === memory.type &&
  stored.body === memory.body &&
  stored.pinned === (memory.pinned ? 1 : 0);

const pruneVersions = (organizationId: string, slug: string) => {
  if (!quotasEnabled()) return;
  db.query(
    `DELETE FROM memory_versions WHERE organization_id = ? AND slug = ? AND id NOT IN (
       SELECT id FROM memory_versions WHERE organization_id = ? AND slug = ? ORDER BY id DESC LIMIT ?)`,
  ).run(organizationId, slug, organizationId, slug, env.RUNELAY_MAX_MEMORY_VERSIONS);
};

const snapshotVersion = (organizationId: string, slug: string, viewerId: string | null) => {
  db.query(
    `INSERT INTO memory_versions (organization_id, slug, name, description, body)
     SELECT organization_id, slug, name, description, body FROM memories
     WHERE organization_id = ? AND slug = ? AND ${memoryVisibleTo("memories")}`,
  ).run(organizationId, slug, viewerId);
  pruneVersions(organizationId, slug);
};

const countMemories = (organizationId: string) =>
  db
    .query<{ total: number }, [string]>("SELECT COUNT(*) AS total FROM memories WHERE organization_id = ?")
    .get(organizationId)?.total ?? 0;

const countExistingSlugs = (organizationId: string, slugs: string[]) =>
  db
    .query<{ total: number }, [string, string]>(
      "SELECT COUNT(*) AS total FROM memories WHERE organization_id = ? AND slug IN (SELECT value FROM json_each(?))",
    )
    .get(organizationId, JSON.stringify(slugs))?.total ?? 0;

export const memoryQuota = (organizationId: string, slugs: string[]): Result<null> => {
  if (!quotasEnabled()) return ok(null);
  const counted = attemptSync(() => {
    const unique = [...new Set(slugs)];
    return {
      current: countMemories(organizationId),
      adding: unique.length - countExistingSlugs(organizationId, unique),
    };
  }, "STORAGE_FAILED");
  if (counted.error) return counted;
  const { current, adding } = counted.data;
  return withinQuota(current, adding, env.RUNELAY_MAX_MEMORIES, QUOTA_MESSAGES.memories(env.RUNELAY_MAX_MEMORIES));
};

export const listMemories = (
  organizationId: string,
  { query, type, pinned, visibility, folder, cursor, limit }: ListMemoriesInput,
  viewerId: string | null = null,
): Result<Page<MemoryListItemView>> => {
  const match = query ? toFtsQuery(query, "AND") : null;
  const where = ["m.organization_id = ?", memoryVisibleTo("m")];
  const params: SQLQueryBindings[] = [organizationId, viewerId];
  if (visibility) where.push(visibility === "shared" ? "m.owner_user_id IS NULL" : "m.owner_user_id IS NOT NULL");
  if (type) {
    where.push("m.type = ?");
    params.push(type);
  }
  if (pinned) {
    where.push("m.pinned = ?");
    params.push(pinned === "true" ? 1 : 0);
  }
  if (folder === MEMORY_FOLDER_NONE) where.push("m.folder_id IS NULL");
  else if (folder) {
    where.push(
      "m.folder_id IN (SELECT ? UNION ALL SELECT id FROM memory_folders WHERE organization_id = ? AND parent_id = ?)",
    );
    params.push(folder, organizationId, folder);
  }
  if (match) {
    where.push("memories_fts MATCH ?");
    params.push(match);
  }
  const from = match
    ? "memories m JOIN memories_fts ON memories_fts.organization_id = m.organization_id AND memories_fts.slug = m.slug"
    : "memories m";
  const order = match ? "bm25(memories_fts, 4, 6, 3, 1)" : "m.pinned DESC, m.updated_at DESC";
  return attemptSync(() => {
    const rows = db
      .query<MemoryListRow, SQLQueryBindings[]>(
        `SELECT ${MEMORY_LIST_COLUMNS} FROM (
           SELECT m.organization_id, m.slug, m.name, m.description, m.type, m.pinned, m.folder_id, m.owner_user_id,
             m.updated_at
           FROM ${from} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ? OFFSET ?) m`,
      )
      .all(viewerId, ...params, limit, cursor);
    const items = rows.map((row) => ({ ...row, pinned: row.pinned === 1 }));
    if (rows.length < limit && (cursor === 0 || rows.length > 0)) return pageOf(items, cursor + rows.length, cursor);
    const total =
      db
        .query<{ total: number }, SQLQueryBindings[]>(
          `SELECT COUNT(*) AS total FROM ${from} WHERE ${where.join(" AND ")}`,
        )
        .get(...params)?.total ?? 0;
    return pageOf(items, total, cursor);
  }, "STORAGE_FAILED");
};

export const findMemory = (
  organizationId: string,
  slug: string,
  viewerId: string | null = null,
): Result<MemoryView> => {
  const row = attemptSync(
    () =>
      db
        .query<MemoryDetailRow, (string | null)[]>(
          `SELECT ${MEMORY_LIST_COLUMNS}, m.body, m.created_at AS createdAt,
             (SELECT json_group_array(to_slug) FROM (
               SELECT to_slug FROM memory_links WHERE organization_id = m.organization_id AND from_slug = m.slug
               ORDER BY to_slug)) AS links,
             (SELECT json_group_array(from_slug) FROM (
               SELECT l.from_slug FROM memory_links l INDEXED BY memory_links_to
               JOIN memories f ON f.organization_id = l.organization_id AND f.slug = l.from_slug
               WHERE l.organization_id = m.organization_id AND l.to_slug = m.slug AND ${memoryVisibleTo("f")}
               ORDER BY l.from_slug)) AS backlinks,
             (SELECT json_group_array(to_slug) FROM (
               SELECT l.to_slug FROM memory_links l
               WHERE l.organization_id = m.organization_id AND l.from_slug = m.slug
                 AND NOT EXISTS (SELECT 1 FROM memories t
                   WHERE t.organization_id = l.organization_id AND t.slug = l.to_slug AND ${memoryVisibleTo("t")})
               ORDER BY l.to_slug)) AS brokenLinks
           FROM memories m WHERE m.organization_id = ? AND m.slug = ? AND ${memoryVisibleTo("m")}`,
        )
        .get(viewerId, viewerId, viewerId, organizationId, slug, viewerId),
    "STORAGE_FAILED",
  );
  if (row.error) return row;
  if (!row.data) return fail("MEMORY_NOT_FOUND", `Memória "${slug}" não encontrada.`);
  const { links, backlinks, brokenLinks, pinned, ...rest } = row.data;
  return attemptSync(
    () => ({
      ...rest,
      pinned: pinned === 1,
      links: JSON.parse(links) as string[],
      backlinks: JSON.parse(backlinks) as string[],
      brokenLinks: JSON.parse(brokenLinks) as string[],
    }),
    "STORAGE_FAILED",
  );
};

export const memoryExists = (organizationId: string, slug: string, viewerId: string | null = null): Result<boolean> => {
  const row = attemptSync(
    () =>
      db
        .query(`SELECT 1 FROM memories WHERE organization_id = ? AND slug = ? AND ${memoryVisibleTo("memories")}`)
        .get(organizationId, slug, viewerId),
    "STORAGE_FAILED",
  );
  return row.error ? row : ok(row.data !== null);
};

export const readMemoryBody = (
  organizationId: string,
  slug: string,
  viewerId: string | null = null,
): Result<string | null> =>
  attemptSync(
    () =>
      db
        .query<{ body: string }, [string, string, string | null]>(
          `SELECT body FROM memories WHERE organization_id = ? AND slug = ? AND ${memoryVisibleTo("memories")}`,
        )
        .get(organizationId, slug, viewerId)?.body ?? null,
    "STORAGE_FAILED",
  );

export const memoryInHiddenFolder = (organizationId: string, slug: string, viewerId: string | null): Result<boolean> =>
  attemptSync(
    () =>
      db
        .query(
          `SELECT 1 FROM memories WHERE organization_id = ? AND slug = ? AND ${memoryVisibleTo("memories")}
             AND ${inHiddenFolder("memories")}`,
        )
        .get(organizationId, slug, viewerId, viewerId) !== null,
    "STORAGE_FAILED",
  );

export const insertMemory = (
  organizationId: string,
  input: CreateMemoryInput,
  createdAt: string | null = null,
  ownerId: string | null = null,
): Result<null> => {
  const quota = memoryQuota(organizationId, [input.slug]);
  if (quota.error) return quota;
  const written = attemptSync(
    db.transaction(() => {
      const inserted = db
        .query(
          `INSERT INTO memories (organization_id, slug, name, description, type, body, pinned, created_at,
             owner_user_id, folder_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, ${SQL_NOW}), ?, ?)
           ON CONFLICT(organization_id, slug) DO NOTHING`,
        )
        .run(
          organizationId,
          input.slug,
          input.name,
          input.description,
          input.type,
          input.body,
          input.pinned ? 1 : 0,
          createdAt,
          ownerId,
          input.folderId ?? null,
        );
      if (!inserted.changes) return false;
      syncDerived(organizationId, input, false);
      return true;
    }),
    "STORAGE_FAILED",
  );
  if (written.error) return written;
  return written.data ? ok(null) : fail("ALREADY_EXISTS", `Já existe uma memória "${input.slug}".`);
};

export const updateMemoryRow = (
  organizationId: string,
  slug: string,
  input: UpdateMemoryInput,
  viewerId: string | null = null,
): Result<null> => {
  const owner = ownerFor(input.visibility, viewerId);
  const written = attemptSync(
    db.transaction(() => {
      snapshotVersion(organizationId, slug, viewerId);
      const updated = db
        .query<MemoryContent, SQLQueryBindings[]>(
          `UPDATE memories SET
             name = COALESCE(?, name), description = COALESCE(?, description), type = COALESCE(?, type),
             body = COALESCE(?, body), pinned = COALESCE(?, pinned),
             owner_user_id = CASE WHEN ? THEN ? ELSE owner_user_id END,
             folder_id = CASE WHEN ? THEN ? ELSE folder_id END, updated_at = ${SQL_NOW}
           WHERE organization_id = ? AND slug = ? AND ${memoryVisibleTo("memories")}
           RETURNING slug, name, description, body`,
        )
        .get(
          input.name ?? null,
          input.description ?? null,
          input.type ?? null,
          input.body ?? null,
          input.pinned === undefined ? null : input.pinned ? 1 : 0,
          owner === undefined ? 0 : 1,
          owner ?? null,
          input.folderId === undefined ? 0 : 1,
          input.folderId ?? null,
          organizationId,
          slug,
          viewerId,
        );
      if (!updated) return false;
      if (owner === null) releasePrivateCalls(organizationId, "memories", [slug], viewerId);
      syncDerived(organizationId, updated);
      return true;
    }),
    "STORAGE_FAILED",
  );
  if (written.error) return written;
  return written.data ? ok(null) : fail("MEMORY_NOT_FOUND", `Memória "${slug}" não encontrada.`);
};

const keepCallsRestricted = (organizationId: string, removed: RemovedMemoryRow[]) => {
  const restricted = new Set(
    db
      .query<{ id: string }, [string]>(
        `SELECT f.id FROM memory_folders f WHERE f.organization_id = ? AND ${effectiveRoleIds("f")} IS NOT NULL`,
      )
      .all(organizationId)
      .map(({ id }) => id),
  );
  const filed = removed.filter(({ folderId }) => folderId !== null && restricted.has(folderId));
  if (filed.length === 0) return;
  db.query(
    `UPDATE tool_calls SET folder_id = (SELECT value FROM json_each(?2) WHERE key = tool_calls.tool)
     WHERE organization_id = ?1 AND source = 'memories' AND tool IN (SELECT key FROM json_each(?2))`,
  ).run(organizationId, JSON.stringify(Object.fromEntries(filed.map(({ slug, folderId }) => [slug, folderId]))));
};

export const deleteMemoryRow = (organizationId: string, slug: string, viewerId: string | null = null): Result<null> => {
  const deleted = attemptSync(
    db.transaction(() => {
      const removed = db
        .query<RemovedMemoryRow, [string, string, string | null]>(
          `DELETE FROM memories WHERE organization_id = ? AND slug = ? AND ${memoryVisibleTo("memories")}
           RETURNING slug, folder_id AS folderId`,
        )
        .get(organizationId, slug, viewerId);
      if (!removed) return false;
      keepCallsRestricted(organizationId, [removed]);
      db.query("DELETE FROM source_context WHERE organization_id = ? AND kind = 'memory' AND slug = ?").run(
        organizationId,
        slug,
      );
      db.query("DELETE FROM memory_links WHERE organization_id = ? AND from_slug = ?").run(organizationId, slug);
      db.query("DELETE FROM memory_versions WHERE organization_id = ? AND slug = ?").run(organizationId, slug);
      deleteSearchRow(organizationId, slug);
      return true;
    }),
    "STORAGE_FAILED",
  );
  if (deleted.error) return deleted;
  return deleted.data ? ok(null) : fail("MEMORY_NOT_FOUND", `Memória "${slug}" não encontrada.`);
};

export const deleteMemoryRows = (
  organizationId: string,
  slugs: string[],
  viewerId: string | null = null,
): Result<number> =>
  attemptSync(
    db.transaction(() => {
      const removed = db
        .query<RemovedMemoryRow, [string, string, string | null]>(
          `DELETE FROM memories
           WHERE organization_id = ? AND slug IN (SELECT value FROM json_each(?)) AND ${memoryVisibleTo("memories")}
           RETURNING slug, folder_id AS folderId`,
        )
        .all(organizationId, JSON.stringify(slugs), viewerId);
      keepCallsRestricted(organizationId, removed);
      const targets = JSON.stringify(removed.map(({ slug }) => slug));
      const bySlug = "IN (SELECT value FROM json_each(?))";
      db.query(`DELETE FROM source_context WHERE organization_id = ? AND kind = 'memory' AND slug ${bySlug}`).run(
        organizationId,
        targets,
      );
      db.query(`DELETE FROM memory_links WHERE organization_id = ? AND from_slug ${bySlug}`).run(
        organizationId,
        targets,
      );
      db.query(`DELETE FROM memory_versions WHERE organization_id = ? AND slug ${bySlug}`).run(organizationId, targets);
      if (removed.length <= MEMORY_SEARCH_MATCH_DELETE_LIMIT) {
        for (const { slug } of removed) deleteSearchRow(organizationId, slug);
      } else {
        db.query(`DELETE FROM memories_fts WHERE organization_id = ? AND slug ${bySlug}`).run(organizationId, targets);
      }
      return removed.length;
    }),
    "STORAGE_FAILED",
  );

export const listVersions = (
  organizationId: string,
  slug: string,
  viewerId: string | null = null,
): Result<MemoryVersionView[]> =>
  attemptSync(
    () =>
      db
        .query<MemoryVersionView, [string, string, string | null]>(
          `SELECT v.id, v.name, v.description, v.body, v.created_at AS createdAt FROM memory_versions v
           WHERE v.organization_id = ? AND v.slug = ?
             AND EXISTS (SELECT 1 FROM memories m WHERE m.organization_id = v.organization_id AND m.slug = v.slug
               AND ${memoryVisibleTo("m")})
           ORDER BY v.id DESC`,
        )
        .all(organizationId, slug, viewerId),
    "STORAGE_FAILED",
  );

export const describeHealth = (
  organizationId: string,
  staleDays: number,
  viewerId: string | null = null,
): Result<MemoryHealthView> =>
  attemptSync(() => {
    const stale = db
      .query<MemoryRefView, [string, string | null, string]>(
        `SELECT ${MEMORY_REF_COLUMNS} FROM memories m
         WHERE m.organization_id = ? AND ${memoryVisibleTo("m")}
           AND m.updated_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)
         ORDER BY m.updated_at`,
      )
      .all(organizationId, viewerId, `-${staleDays} days`);
    const brokenLinks = db
      .query<{ from: string; to: string }, [string, string | null, string | null]>(
        `SELECT l.from_slug AS "from", l.to_slug AS "to" FROM memory_links l
         JOIN memories f ON f.organization_id = l.organization_id AND f.slug = l.from_slug
         WHERE l.organization_id = ? AND ${memoryVisibleTo("f")}
           AND NOT EXISTS (SELECT 1 FROM memories t
             WHERE t.organization_id = l.organization_id AND t.slug = l.to_slug AND ${memoryVisibleTo("t")})
         ORDER BY l.from_slug, l.to_slug`,
      )
      .all(organizationId, viewerId, viewerId);
    const isolated = db
      .query<MemoryRefView, [string, string | null, string | null]>(
        `SELECT ${MEMORY_REF_COLUMNS} FROM memories m
         WHERE m.organization_id = ? AND ${memoryVisibleTo("m")}
           AND NOT EXISTS (SELECT 1 FROM memory_links l WHERE l.organization_id = m.organization_id AND l.from_slug = m.slug)
           AND NOT EXISTS (SELECT 1 FROM memory_links l INDEXED BY memory_links_to
             JOIN memories f ON f.organization_id = l.organization_id AND f.slug = l.from_slug
             WHERE l.organization_id = m.organization_id AND l.to_slug = m.slug AND ${memoryVisibleTo("f")})
         ORDER BY m.name`,
      )
      .all(organizationId, viewerId, viewerId);
    const total =
      db
        .query<{ total: number }, [string, string | null]>(
          `SELECT COUNT(*) AS total FROM memories WHERE organization_id = ? AND ${memoryVisibleTo("memories")}`,
        )
        .get(organizationId, viewerId)?.total ?? 0;
    return { staleDays, stale, brokenLinks, isolated, total };
  }, "STORAGE_FAILED");

export const describeGraph = (organizationId: string, viewerId: string | null = null): Result<MemoryGraphView> =>
  attemptSync(() => {
    const nodes = db
      .query<MemoryGraphNodeRow, (string | null)[]>(
        `WITH ${MEMORY_GRAPH_EDGES},
         ends AS (SELECT source AS slug FROM edges UNION ALL SELECT target FROM edges),
         degrees AS (SELECT slug, COUNT(*) AS degree FROM ends GROUP BY slug)
         SELECT m.slug, m.name, m.type, m.pinned, m.folder_id AS folderId, COALESCE(d.degree, 0) AS degree
         FROM memories m LEFT JOIN degrees d ON d.slug = m.slug
         WHERE m.organization_id = ? AND ${memoryVisibleTo("m")} ORDER BY m.slug`,
      )
      .all(organizationId, viewerId, viewerId, organizationId, viewerId);
    const edges = db
      .query<MemoryGraphEdgeView, (string | null)[]>(
        `WITH ${MEMORY_GRAPH_EDGES} SELECT source, target FROM edges ORDER BY source, target`,
      )
      .all(organizationId, viewerId, viewerId);
    return {
      nodes: nodes.map((node) => ({ ...node, pinned: node.pinned === 1 })),
      edges,
      folders: readFolders(organizationId, viewerId),
    };
  }, "STORAGE_FAILED");

const reachesBeyond = (roles: string[] | null, other: string[] | null) =>
  other !== null && (roles === null || roles.some((id) => !other.includes(id)));

const parseRoles = (roleIds: string | null | undefined) => (roleIds ? (JSON.parse(roleIds) as string[]) : null);

export const describeAccessChange = (
  organizationId: string,
  slugs: string[],
  folderId: string | null,
  viewerId: string | null,
): Result<AccessChange> =>
  attemptSync(() => {
    const target = db
      .query<{ roleIds: string | null }, [string, string | null]>(
        `SELECT ${effectiveRoleIds("f")} AS roleIds FROM memory_folders f WHERE f.organization_id = ? AND f.id = ?`,
      )
      .get(organizationId, folderId);
    const next = parseRoles(target?.roleIds);
    const current = db
      .query<{ roleIds: string | null }, [string, string, string | null]>(
        `SELECT DISTINCT (SELECT ${effectiveRoleIds("f")} FROM memory_folders f
           WHERE f.organization_id = m.organization_id AND f.id = m.folder_id) AS roleIds
         FROM memories m WHERE m.organization_id = ? AND m.slug IN (SELECT value FROM json_each(?))
           AND m.owner_user_id IS NULL AND ${memoryVisibleTo("m")}`,
      )
      .all(organizationId, JSON.stringify(slugs), viewerId)
      .map(({ roleIds }) => parseRoles(roleIds));
    return {
      hides: current.some((roles) => reachesBeyond(roles, next)),
      opens: current.some((roles) => reachesBeyond(next, roles)),
    };
  }, "STORAGE_FAILED");

export const moveMemoriesToFolder = (
  organizationId: string,
  { slugs, folderId }: BulkMemoryFolderInput,
  viewerId: string | null = null,
): Result<number> =>
  attemptSync(
    () =>
      db
        .query(
          `UPDATE memories SET folder_id = ?
           WHERE organization_id = ? AND slug IN (SELECT value FROM json_each(?)) AND ${memoryVisibleTo("memories")}`,
        )
        .run(folderId, organizationId, JSON.stringify(slugs), viewerId).changes,
    "STORAGE_FAILED",
  );

export const updateMemoriesOwner = (
  organizationId: string,
  slugs: string[],
  ownerId: string | null,
  viewerId: string | null,
  ownedOnly = false,
): Result<number> =>
  attemptSync(
    db.transaction(() => {
      const changed = db
        .query<{ slug: string }, SQLQueryBindings[]>(
          `UPDATE memories SET owner_user_id = ?, updated_at = ${SQL_NOW}
           WHERE organization_id = ? AND slug IN (SELECT value FROM json_each(?)) AND ${memoryVisibleTo("memories")}
             AND NOT ${inHiddenFolder("memories")} AND owner_user_id IS NOT ? ${ownedOnly ? "AND owner_user_id IS NOT NULL" : ""}
           RETURNING slug`,
        )
        .all(ownerId, organizationId, JSON.stringify(slugs), viewerId, viewerId, ownerId)
        .map(({ slug }) => slug);
      if (ownerId === null) releasePrivateCalls(organizationId, "memories", changed, viewerId);
      return changed.length;
    }),
    "STORAGE_FAILED",
  );

export const findMissingImportFolder = (
  organizationId: string,
  memories: ImportedMemoryInput[],
  viewerId: string | null = null,
): Result<string | null> => {
  const filed = memories.flatMap(({ slug, folderId }) => (folderId ? [{ slug, folderId }] : []));
  if (filed.length === 0) return ok(null);
  return attemptSync(
    () =>
      db
        .query<{ folderId: string }, [string, string, string | null]>(
          `SELECT i.value ->> 'folderId' AS folderId FROM json_each(?1) i
           WHERE NOT EXISTS (SELECT 1 FROM memories m
               WHERE m.organization_id = ?2 AND m.slug = i.value ->> 'slug')
             AND NOT EXISTS (SELECT 1 FROM memory_folders f
               WHERE f.organization_id = ?2 AND f.id = i.value ->> 'folderId' AND ${folderVisibleTo("f", "?3")})
           LIMIT 1`,
        )
        .get(JSON.stringify(filed), organizationId, viewerId)?.folderId ?? null,
    "STORAGE_FAILED",
  );
};

export const upsertMemories = (
  organizationId: string,
  memories: ImportedMemoryInput[],
  viewerId: string | null = null,
  canPin = false,
): Result<ImportResultView> =>
  attemptSync(
    db.transaction(() => {
      const stored = db.query<StoredMemoryRow, [string | null, string, string]>(
        `SELECT name, description, type, body, pinned, updated_at AS updatedAt, owner_user_id AS ownerId,
           ${memoryVisibleTo("memories")} AS visible
         FROM memories WHERE organization_id = ? AND slug = ?`,
      );
      const version = db.query(
        `INSERT INTO memory_versions (organization_id, slug, name, description, body)
         SELECT organization_id, slug, name, description, body FROM memories
         WHERE organization_id = ? AND slug = ? AND (name <> ? OR description <> ? OR body <> ?)`,
      );
      const upsert = db.query(
        `INSERT INTO memories (organization_id, slug, name, description, type, body, pinned, owner_user_id, folder_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(organization_id, slug) DO UPDATE SET
           name = excluded.name, description = excluded.description, type = excluded.type, body = excluded.body,
           pinned = excluded.pinned, updated_at = ${SQL_NOW}`,
      );
      const skipped: string[] = [];
      const unchanged: string[] = [];
      for (const incoming of memories) {
        const current = stored.get(viewerId, organizationId, incoming.slug);
        const memory = canPin ? incoming : { ...incoming, pinned: current?.pinned === 1 };
        if (current && !current.visible) {
          skipped.push(memory.slug);
          continue;
        }
        if (current && isSameMemory(current, memory)) {
          unchanged.push(memory.slug);
          continue;
        }
        const exposesPrivate = memory.visibility === "private" && current?.ownerId === null;
        if (exposesPrivate || isStoredNewer(current?.updatedAt, memory.updatedAt)) {
          skipped.push(memory.slug);
          continue;
        }
        version.run(organizationId, memory.slug, memory.name, memory.description, memory.body);
        pruneVersions(organizationId, memory.slug);
        upsert.run(
          organizationId,
          memory.slug,
          memory.name,
          memory.description,
          memory.type,
          memory.body,
          memory.pinned ? 1 : 0,
          ownerFor(memory.visibility, viewerId) ?? null,
          memory.folderId ?? null,
        );
        syncDerived(organizationId, memory, current !== null);
      }
      const written = memories.length - skipped.length - unchanged.length;
      return { imported: written + unchanged.length, written, skipped, unchanged };
    }),
    "STORAGE_FAILED",
  );
