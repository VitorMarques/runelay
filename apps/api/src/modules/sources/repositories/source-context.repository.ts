import { attemptSync, type BulkSourceContextInput, type Result } from "@runelay/shared";
import { db } from "@/db/connection";
import { memoryVisibleTo } from "@/modules/memory-folders/utils/folder-access";
import type { SourceContextItemRow } from "@/modules/sources/types/source.types";
import { visibleTo } from "@/shared/utils/visibility";

const HIDDEN_LINK = `EXISTS (
    SELECT 1 FROM memories m WHERE source_context.kind = 'memory' AND m.organization_id = source_context.organization_id
      AND m.slug = source_context.slug AND NOT ${memoryVisibleTo("m")}
  ) OR EXISTS (
    SELECT 1 FROM skills k WHERE source_context.kind = 'skill' AND k.organization_id = source_context.organization_id
      AND k.slug = source_context.slug AND k.owner_user_id IS NOT NULL AND k.owner_user_id IS NOT ?
  )`;

const BULK_LINK_MINIMUM = 50;

const visibleKeys = (
  table: "sources" | "memories" | "skills",
  organizationId: string,
  keys: string[],
  viewerId: string | null,
) => {
  const column = table === "sources" ? "name" : "slug";
  const visible = table === "memories" ? memoryVisibleTo : visibleTo;
  return db
    .query<{ key: string }, [string, string, string | null]>(
      `SELECT t.${column} AS key FROM ${table} t
       WHERE t.organization_id = ? AND t.${column} IN (SELECT value FROM json_each(?)) AND ${visible("t")}`,
    )
    .all(organizationId, JSON.stringify(keys), viewerId)
    .map(({ key }) => key);
};

export const linkSourceContext = (
  organizationId: string,
  { names, memories, skills, mode }: BulkSourceContextInput,
  viewerId: string | null,
): Result<number> =>
  attemptSync(
    db.transaction(() => {
      const sources = visibleKeys("sources", organizationId, names, viewerId);
      const memorySlugs = visibleKeys("memories", organizationId, memories, viewerId);
      const skillSlugs = visibleKeys("skills", organizationId, skills, viewerId);
      const linkTotal = sources.length * (memorySlugs.length + skillSlugs.length);
      if (mode === "add" && linkTotal >= BULK_LINK_MINIMUM) {
        const insertAll = db.query(
          `INSERT OR IGNORE INTO source_context (organization_id, source_name, kind, slug)
           SELECT ?, s.value, ?, i.value FROM json_each(?) s CROSS JOIN json_each(?) i`,
        );
        const sourceList = JSON.stringify(sources);
        insertAll.run(organizationId, "memory", sourceList, JSON.stringify(memorySlugs));
        insertAll.run(organizationId, "skill", sourceList, JSON.stringify(skillSlugs));
        return sources.length;
      }
      const links = [
        ...memorySlugs.map((slug) => ["memory", slug] as const),
        ...skillSlugs.map((slug) => ["skill", slug] as const),
      ];
      const clear = db.query(
        `DELETE FROM source_context WHERE organization_id = ? AND source_name = ? AND NOT (${HIDDEN_LINK})`,
      );
      const insert = db.query(
        "INSERT OR IGNORE INTO source_context (organization_id, source_name, kind, slug) VALUES (?, ?, ?, ?)",
      );
      const remove = db.query(
        "DELETE FROM source_context WHERE organization_id = ? AND source_name = ? AND kind = ? AND slug = ?",
      );
      for (const source of sources) {
        if (mode === "replace") clear.run(organizationId, source, viewerId, viewerId);
        for (const [kind, slug] of links) (mode === "remove" ? remove : insert).run(organizationId, source, kind, slug);
      }
      return sources.length;
    }),
    "STORAGE_FAILED",
  );

export const listSourceContextItems = (
  organizationId: string,
  sources: string[],
  viewerId: string | null,
): Result<SourceContextItemRow[]> =>
  attemptSync(
    () =>
      db
        .query<SourceContextItemRow, [string | null, string | null, string, string]>(
          `SELECT sc.source_name AS source, sc.kind, sc.slug,
             COALESCE(m.name, k.name) AS name, COALESCE(m.description, k.description) AS description
           FROM source_context sc
           LEFT JOIN memories m ON sc.kind = 'memory' AND m.organization_id = sc.organization_id AND m.slug = sc.slug
             AND ${memoryVisibleTo("m")}
           LEFT JOIN skills k ON sc.kind = 'skill' AND k.organization_id = sc.organization_id AND k.slug = sc.slug
             AND k.enabled = 1 AND ${visibleTo("k")}
           WHERE sc.organization_id = ? AND sc.source_name IN (SELECT value FROM json_each(?))
             AND (m.slug IS NOT NULL OR k.slug IS NOT NULL)
           ORDER BY sc.source_name, sc.kind, sc.slug`,
        )
        .all(viewerId, viewerId, organizationId, JSON.stringify(sources)),
    "STORAGE_FAILED",
  );
