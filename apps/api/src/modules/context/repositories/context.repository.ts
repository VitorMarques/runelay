import type { SQLQueryBindings } from "bun:sqlite";
import { attemptSync, type ContextHitView, type ContextSearchInput, ok, type Result } from "@runelay/shared";
import { db } from "@/db/connection";
import { SNIPPET_TOKENS } from "@/modules/context/constants/context.constants";
import type {
  BriefSources,
  MemoryIndexRow,
  PinnedMemoryRow,
  SkillIndexRow,
} from "@/modules/context/types/context.types";
import { folderScope } from "@/modules/memory-folders/constants/memory-folder.constants";
import { readFolders } from "@/modules/memory-folders/repositories/memory-folder.repository";
import { resolveMemoryFolder } from "@/modules/memory-folders/services/memory-folder.service";
import { folderVisibleTo, memoryVisibleTo } from "@/modules/memory-folders/utils/folder-access";
import { toFtsQuery } from "@/shared/utils/fts-query";
import { visibleTo } from "@/shared/utils/visibility";

const MEMORY_DETAILS = `m.type, f.id AS folderId,
    CASE WHEN p.id IS NULL THEN f.name ELSE p.name || ' / ' || f.name END AS folder, m.updated_at AS updatedAt`;

const MEMORY_FOLDER_JOIN = `LEFT JOIN memory_folders f ON f.organization_id = m.organization_id AND f.id = m.folder_id
    AND ${folderVisibleTo("f")}
  LEFT JOIN memory_folders p ON p.organization_id = f.organization_id AND p.id = f.parent_id`;

const HIT_COLUMNS = "kind, slug, name, description, snippet, type, folderId, folder, updatedAt";

const FTS_RANK = "bm25(4, 6, 3, 1)";

const MEMORY_HITS = `SELECT 'memory' AS kind, memories_fts.slug, memories_fts.name, memories_fts.description,
    snippet(memories_fts, -1, '**', '**', '...', ${SNIPPET_TOKENS}) AS snippet, ${MEMORY_DETAILS},
    memories_fts.rank AS rank
  FROM memories_fts CROSS JOIN memories m ON m.organization_id = memories_fts.organization_id AND m.slug = memories_fts.slug
  ${MEMORY_FOLDER_JOIN}
  WHERE memories_fts MATCH ? AND memories_fts.rank MATCH '${FTS_RANK}' AND memories_fts.organization_id = ? AND ${memoryVisibleTo("m")}`;

const SKILL_HITS = `SELECT 'skill' AS kind, skills_fts.slug, skills_fts.name, skills_fts.description,
    snippet(skills_fts, -1, '**', '**', '...', ${SNIPPET_TOKENS}) AS snippet,
    NULL AS type, NULL AS folderId, NULL AS folder, s.updated_at AS updatedAt, skills_fts.rank AS rank
  FROM skills_fts CROSS JOIN skills s ON s.organization_id = skills_fts.organization_id AND s.slug = skills_fts.slug
  WHERE skills_fts MATCH ? AND skills_fts.rank MATCH '${FTS_RANK}' AND skills_fts.organization_id = ? AND s.enabled = 1 AND ${visibleTo("s")}`;

const listFolderMemories = (
  organizationId: string,
  folderId: string,
  limit: number,
  viewerId: string | null,
): Result<ContextHitView[]> =>
  attemptSync(
    () =>
      db
        .query<ContextHitView, SQLQueryBindings[]>(
          `SELECT 'memory' AS kind, m.slug, m.name, m.description, '' AS snippet, ${MEMORY_DETAILS}
           FROM memories m ${MEMORY_FOLDER_JOIN}
           WHERE m.organization_id = ? AND ${memoryVisibleTo("m")} AND ${folderScope("m")}
           ORDER BY m.pinned DESC, m.updated_at DESC LIMIT ?`,
        )
        .all(viewerId, organizationId, viewerId, folderId, organizationId, folderId, limit),
    "STORAGE_FAILED",
  );

export const searchContext = (
  organizationId: string,
  { query, kind, limit, folder }: ContextSearchInput,
  viewerId: string | null = null,
): Result<ContextHitView[]> => {
  const scope = folder ? resolveMemoryFolder(organizationId, folder, viewerId) : null;
  if (scope?.error) return scope;
  const folderId = scope?.data?.id;
  const match = toFtsQuery(query, "OR");
  if (folderId && kind === "skill") return ok([]);
  if (folderId && !match) return listFolderMemories(organizationId, folderId, limit, viewerId);
  if (!match) return ok([]);
  const memoryHits = folderId ? `${MEMORY_HITS} AND ${folderScope("m")}` : MEMORY_HITS;
  const memoryParams = folderId ? [folderId, organizationId, folderId] : [];
  const parts = [...(kind !== "skill" ? [memoryHits] : []), ...(kind !== "memory" && !folderId ? [SKILL_HITS] : [])];
  const params: SQLQueryBindings[] = parts.flatMap((part) => [
    ...(part === memoryHits ? [viewerId] : []),
    match,
    organizationId,
    viewerId,
    ...(part === memoryHits ? memoryParams : []),
    limit,
  ]);
  const ranked = parts.map((part) => `SELECT * FROM (${part} ORDER BY rank LIMIT ?)`);
  return attemptSync(
    () =>
      db
        .query<ContextHitView, SQLQueryBindings[]>(
          `SELECT ${HIT_COLUMNS} FROM (
             SELECT *, ROW_NUMBER() OVER (PARTITION BY kind ORDER BY rank) AS position
             FROM (${ranked.join(" UNION ALL ")})
           ) ORDER BY position, kind LIMIT ?`,
        )
        .all(...params, limit),
    "STORAGE_FAILED",
  );
};

export const memoryBodies = (
  organizationId: string,
  slugs: string[],
  viewerId: string | null = null,
): Result<Map<string, string>> =>
  slugs.length === 0
    ? ok(new Map())
    : attemptSync(
        () =>
          new Map(
            db
              .query<{ slug: string; body: string }, (string | null)[]>(
                `SELECT slug, body FROM memories WHERE organization_id = ? AND slug IN (${slugs.map(() => "?").join(", ")})
                   AND ${memoryVisibleTo("memories")}`,
              )
              .all(organizationId, ...slugs, viewerId)
              .map(({ slug, body }) => [slug, body]),
          ),
        "STORAGE_FAILED",
      );

const PINNED_SQL = `SELECT slug, name, description FROM memories
  WHERE organization_id = ? AND pinned = 1 AND ${memoryVisibleTo("memories")} ORDER BY name, slug`;

export const listPinnedMemories = (organizationId: string, viewerId: string | null = null): Result<PinnedMemoryRow[]> =>
  attemptSync(
    () => db.query<PinnedMemoryRow, [string, string | null]>(PINNED_SQL).all(organizationId, viewerId),
    "STORAGE_FAILED",
  );

export const loadBriefSources = (organizationId: string, viewerId: string | null = null): Result<BriefSources> =>
  attemptSync(
    () => ({
      folders: readFolders(organizationId, viewerId),
      pinned: db.query<PinnedMemoryRow, [string, string | null]>(PINNED_SQL).all(organizationId, viewerId),
      memories: db
        .query<MemoryIndexRow, [string, string | null]>(
          `SELECT slug, name, description, type, folder_id AS folderId FROM memories
           WHERE organization_id = ? AND pinned = 0 AND ${memoryVisibleTo("memories")}
           ORDER BY CASE type WHEN 'feedback' THEN 0 WHEN 'user' THEN 1 WHEN 'project' THEN 2 ELSE 3 END, updated_at DESC`,
        )
        .all(organizationId, viewerId),
      skills: db
        .query<SkillIndexRow, [string, string | null]>(
          `SELECT slug, name, description FROM skills
           WHERE organization_id = ? AND enabled = 1 AND ${visibleTo("skills")} ORDER BY name`,
        )
        .all(organizationId, viewerId),
    }),
    "STORAGE_FAILED",
  );
