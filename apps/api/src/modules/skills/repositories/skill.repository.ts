import type { SQLQueryBindings } from "bun:sqlite";
import {
  attemptSync,
  type CreateSkillInput,
  fail,
  type ImportedSkillInput,
  type ImportResultView,
  type ListSkillsInput,
  ok,
  type Page,
  type Result,
  type SkillExportView,
  type SkillFileInput,
  type SkillFileRefView,
  type SkillFileView,
  type SkillListItemView,
  type SkillView,
  type UpdateSkillInput,
} from "@runelay/shared";
import { env } from "@/config/env";
import { db } from "@/db/connection";
import { releasePrivateCalls } from "@/modules/activity/repositories/activity.repository";
import { SKILL_LIST_COLUMNS } from "@/modules/skills/constants/skill.constants";
import type { SkillContent, SkillDetailRow, SkillListRow, StoredSkillRow } from "@/modules/skills/types/skill.types";
import { QUOTA_MESSAGES } from "@/shared/constants/quota.constants";
import { SQL_NOW } from "@/shared/constants/sql.constants";
import { quotasEnabled, withinQuota } from "@/shared/quota";
import { ftsSlugMatch, toFtsQuery } from "@/shared/utils/fts-query";
import { pageOf } from "@/shared/utils/page";
import { isStoredNewer } from "@/shared/utils/stored-newer";
import { ownerFor, visibleTo } from "@/shared/utils/visibility";

const syncSearch = (organizationId: string, { slug, name, description, body }: SkillContent, alreadyStored = true) => {
  if (alreadyStored) {
    db.query("DELETE FROM skills_fts WHERE skills_fts MATCH ? AND organization_id = ? AND slug = ?").run(
      ftsSlugMatch(slug),
      organizationId,
      slug,
    );
  }
  db.query("INSERT INTO skills_fts (slug, name, description, body, organization_id) VALUES (?, ?, ?, ?, ?)").run(
    slug,
    name,
    description,
    body,
    organizationId,
  );
};

const replaceFiles = (organizationId: string, slug: string, files: SkillFileInput[]) => {
  db.query("DELETE FROM skill_files WHERE organization_id = ? AND skill_slug = ?").run(organizationId, slug);
  const insert = db.query(
    "INSERT OR REPLACE INTO skill_files (organization_id, skill_slug, path, content, size) VALUES (?, ?, ?, ?, ?)",
  );
  for (const file of files) {
    insert.run(organizationId, slug, file.path, file.content, Buffer.byteLength(file.content));
  }
};

export const skillFileQuota = (
  organizationId: string,
  adding: number,
  replacedSlugs: string[],
  replacedFile: { slug: string; path: string } | null = null,
): Result<null> => {
  if (!quotasEnabled()) return ok(null);
  const counted = attemptSync(
    () =>
      db
        .query<{ total: number }, [string, string, string | null, string | null]>(
          `SELECT COUNT(*) AS total FROM skill_files WHERE organization_id = ?
             AND skill_slug NOT IN (SELECT value FROM json_each(?)) AND NOT (skill_slug IS ? AND path IS ?)`,
        )
        .get(organizationId, JSON.stringify(replacedSlugs), replacedFile?.slug ?? null, replacedFile?.path ?? null)
        ?.total ?? 0,
    "STORAGE_FAILED",
  );
  if (counted.error) return counted;
  const max = env.RUNELAY_MAX_SKILL_FILES;
  return withinQuota(counted.data, adding, max, QUOTA_MESSAGES.skillFiles(max));
};

const fileKey = (files: SkillFileInput[]) =>
  JSON.stringify(
    [...files].sort((left, right) => left.path.localeCompare(right.path)).map(({ path, content }) => [path, content]),
  );

const sameSkillFields = (stored: StoredSkillRow, skill: ImportedSkillInput) =>
  stored.name === skill.name &&
  stored.description === skill.description &&
  stored.body === skill.body &&
  stored.enabled === (skill.enabled ? 1 : 0);

export const listSkills = (
  organizationId: string,
  { query, enabled, visibility, cursor, limit }: ListSkillsInput,
  viewerId: string | null = null,
): Result<Page<SkillListItemView>> => {
  const match = query ? toFtsQuery(query, "AND") : null;
  const params: SQLQueryBindings[] = match ? [organizationId, match, viewerId] : [organizationId, viewerId];
  const from = match
    ? "skills s JOIN skills_fts ON skills_fts.organization_id = s.organization_id AND skills_fts.slug = s.slug"
    : "skills s";
  const conditions = match
    ? ["s.organization_id = ?", "skills_fts MATCH ?", visibleTo("s")]
    : ["s.organization_id = ?", visibleTo("s")];
  if (visibility) conditions.push(visibility === "shared" ? "s.owner_user_id IS NULL" : "s.owner_user_id IS NOT NULL");
  if (enabled !== undefined) {
    conditions.push("s.enabled = ?");
    params.push(enabled ? 1 : 0);
  }
  const where = conditions.join(" AND ");
  const order = match ? "bm25(skills_fts, 4, 6, 3, 1)" : "s.name";
  return attemptSync(() => {
    const total =
      db
        .query<{ total: number }, SQLQueryBindings[]>(`SELECT COUNT(*) AS total FROM ${from} WHERE ${where}`)
        .get(...params)?.total ?? 0;
    const rows = db
      .query<SkillListRow, SQLQueryBindings[]>(
        `SELECT ${SKILL_LIST_COLUMNS} FROM ${from} WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, cursor);
    return pageOf(
      rows.map((row) => ({ ...row, enabled: row.enabled === 1 })),
      total,
      cursor,
    );
  }, "STORAGE_FAILED");
};

export const findSkill = (organizationId: string, slug: string, viewerId: string | null = null): Result<SkillView> => {
  const row = attemptSync(
    () =>
      db
        .query<SkillDetailRow, [string, string, string | null]>(
          `SELECT ${SKILL_LIST_COLUMNS}, s.body, s.created_at AS createdAt,
             (SELECT json_group_array(json_object('path', path, 'size', size)) FROM (
               SELECT path, size FROM skill_files WHERE organization_id = s.organization_id AND skill_slug = s.slug
               ORDER BY path)) AS files
           FROM skills s WHERE s.organization_id = ? AND s.slug = ? AND ${visibleTo("s")}`,
        )
        .get(organizationId, slug, viewerId),
    "STORAGE_FAILED",
  );
  if (row.error) return row;
  if (!row.data) return fail("SKILL_NOT_FOUND", `Habilidade "${slug}" não encontrada.`);
  const { files, enabled, ...rest } = row.data;
  return attemptSync(
    () => ({ ...rest, enabled: enabled === 1, files: JSON.parse(files) as SkillFileRefView[] }),
    "STORAGE_FAILED",
  );
};

export const exportSkills = (
  organizationId: string,
  slugs: string[],
  viewerId: string | null = null,
): Result<SkillExportView[]> =>
  attemptSync(() => {
    const placeholders = slugs.map(() => "?").join(", ");
    const rows = db
      .query<Omit<SkillDetailRow, "files">, SQLQueryBindings[]>(
        `SELECT ${SKILL_LIST_COLUMNS}, s.body, s.created_at AS createdAt
         FROM skills s WHERE s.organization_id = ? AND s.slug IN (${placeholders}) AND ${visibleTo("s")}
         ORDER BY s.slug`,
      )
      .all(organizationId, ...slugs, viewerId);
    const files = db
      .query<SkillFileView & { slug: string }, SQLQueryBindings[]>(
        `SELECT skill_slug AS slug, path, content FROM skill_files
         WHERE organization_id = ? AND skill_slug IN (${placeholders}) ORDER BY path`,
      )
      .all(organizationId, ...slugs);
    return rows.map(({ enabled, ...rest }) => ({
      ...rest,
      enabled: enabled === 1,
      files: files.filter((file) => file.slug === rest.slug).map(({ path, content }) => ({ path, content })),
    }));
  }, "STORAGE_FAILED");

export const findSkillFile = (
  organizationId: string,
  slug: string,
  path: string,
  viewerId: string | null = null,
): Result<SkillFileView> => {
  const row = attemptSync(
    () =>
      db
        .query<SkillFileView, [string, string, string, string | null]>(
          `SELECT f.path, f.content FROM skill_files f
           WHERE f.organization_id = ? AND f.skill_slug = ? AND f.path = ?
             AND EXISTS (SELECT 1 FROM skills s WHERE s.organization_id = f.organization_id AND s.slug = f.skill_slug
               AND ${visibleTo("s")})`,
        )
        .get(organizationId, slug, path, viewerId),
    "STORAGE_FAILED",
  );
  if (row.error) return row;
  return row.data ? ok(row.data) : fail("SKILL_FILE_NOT_FOUND", `Arquivo "${path}" não encontrado em "${slug}".`);
};

export const skillExists = (organizationId: string, slug: string, viewerId: string | null = null): Result<boolean> => {
  const row = attemptSync(
    () =>
      db
        .query(`SELECT 1 FROM skills WHERE organization_id = ? AND slug = ? AND ${visibleTo("skills")}`)
        .get(organizationId, slug, viewerId),
    "STORAGE_FAILED",
  );
  return row.error ? row : ok(row.data !== null);
};

export const upsertSkillFile = (
  organizationId: string,
  slug: string,
  { path, content }: SkillFileInput,
  viewerId: string | null = null,
): Result<null> => {
  const quota = skillFileQuota(organizationId, 1, [], { slug, path });
  if (quota.error) return quota;
  const written = attemptSync(
    db.transaction(() => {
      const touched = db
        .query(
          `UPDATE skills SET updated_at = ${SQL_NOW} WHERE organization_id = ? AND slug = ? AND ${visibleTo("skills")}`,
        )
        .run(organizationId, slug, viewerId);
      if (!touched.changes) return false;
      db.query(
        "INSERT OR REPLACE INTO skill_files (organization_id, skill_slug, path, content, size) VALUES (?, ?, ?, ?, ?)",
      ).run(organizationId, slug, path, content, Buffer.byteLength(content));
      return true;
    }),
    "STORAGE_FAILED",
  );
  if (written.error) return written;
  return written.data ? ok(null) : fail("SKILL_NOT_FOUND", `Habilidade "${slug}" não encontrada.`);
};

export const insertSkill = (
  organizationId: string,
  input: CreateSkillInput,
  ownerId: string | null = null,
): Result<null> => {
  const quota = skillFileQuota(organizationId, input.files.length, [input.slug]);
  if (quota.error) return quota;
  const written = attemptSync(
    db.transaction(() => {
      const inserted = db
        .query(
          `INSERT INTO skills (organization_id, slug, name, description, body, enabled, owner_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(organization_id, slug) DO NOTHING`,
        )
        .run(organizationId, input.slug, input.name, input.description, input.body, input.enabled ? 1 : 0, ownerId);
      if (!inserted.changes) return false;
      replaceFiles(organizationId, input.slug, input.files);
      syncSearch(organizationId, input, false);
      return true;
    }),
    "STORAGE_FAILED",
  );
  if (written.error) return written;
  return written.data ? ok(null) : fail("ALREADY_EXISTS", `Já existe uma habilidade "${input.slug}".`);
};

export const updateSkillRow = (
  organizationId: string,
  slug: string,
  input: UpdateSkillInput,
  viewerId: string | null = null,
): Result<null> => {
  const owner = ownerFor(input.visibility, viewerId);
  const quota = input.files ? skillFileQuota(organizationId, input.files.length, [slug]) : ok(null);
  if (quota.error) return quota;
  const written = attemptSync(
    db.transaction(() => {
      const updated = db
        .query<SkillContent, SQLQueryBindings[]>(
          `UPDATE skills SET
             name = COALESCE(?, name), description = COALESCE(?, description), body = COALESCE(?, body),
             enabled = COALESCE(?, enabled), owner_user_id = CASE WHEN ? THEN ? ELSE owner_user_id END,
             updated_at = ${SQL_NOW}
           WHERE organization_id = ? AND slug = ? AND ${visibleTo("skills")}
           RETURNING slug, name, description, body`,
        )
        .get(
          input.name ?? null,
          input.description ?? null,
          input.body ?? null,
          input.enabled === undefined ? null : input.enabled ? 1 : 0,
          owner === undefined ? 0 : 1,
          owner ?? null,
          organizationId,
          slug,
          viewerId,
        );
      if (!updated) return false;
      if (owner === null) releasePrivateCalls(organizationId, "skills", [slug], viewerId);
      if (input.files) replaceFiles(organizationId, slug, input.files);
      syncSearch(organizationId, updated);
      return true;
    }),
    "STORAGE_FAILED",
  );
  if (written.error) return written;
  return written.data ? ok(null) : fail("SKILL_NOT_FOUND", `Habilidade "${slug}" não encontrada.`);
};

export const deleteSkillRow = (organizationId: string, slug: string, viewerId: string | null = null): Result<null> => {
  const deleted = attemptSync(
    db.transaction(() => {
      const removed = db
        .query(`DELETE FROM skills WHERE organization_id = ? AND slug = ? AND ${visibleTo("skills")}`)
        .run(organizationId, slug, viewerId);
      if (!removed.changes) return 0;
      db.query("DELETE FROM source_context WHERE organization_id = ? AND kind = 'skill' AND slug = ?").run(
        organizationId,
        slug,
      );
      db.query("DELETE FROM skill_files WHERE organization_id = ? AND skill_slug = ?").run(organizationId, slug);
      db.query("DELETE FROM skills_fts WHERE skills_fts MATCH ? AND organization_id = ? AND slug = ?").run(
        ftsSlugMatch(slug),
        organizationId,
        slug,
      );
      return removed.changes;
    }),
    "STORAGE_FAILED",
  );
  if (deleted.error) return deleted;
  return deleted.data ? ok(null) : fail("SKILL_NOT_FOUND", `Habilidade "${slug}" não encontrada.`);
};

export const upsertSkills = (
  organizationId: string,
  skills: ImportedSkillInput[],
  viewerId: string | null = null,
): Result<ImportResultView> =>
  attemptSync(
    db.transaction(() => {
      const stored = db.query<StoredSkillRow, [string, string]>(
        `SELECT name, description, body, enabled, updated_at AS updatedAt, owner_user_id AS ownerId FROM skills
         WHERE organization_id = ? AND slug = ?`,
      );
      const storedFiles = db.query<SkillFileInput, [string, string]>(
        "SELECT path, content FROM skill_files WHERE organization_id = ? AND skill_slug = ?",
      );
      const upsert = db.query(
        `INSERT INTO skills (organization_id, slug, name, description, body, enabled, owner_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(organization_id, slug) DO UPDATE SET
           name = excluded.name, description = excluded.description, body = excluded.body,
           enabled = excluded.enabled, updated_at = ${SQL_NOW}`,
      );
      const skipped: string[] = [];
      const unchanged: string[] = [];
      for (const skill of skills) {
        const current = stored.get(organizationId, skill.slug);
        if (current?.ownerId && current.ownerId !== viewerId) {
          skipped.push(skill.slug);
          continue;
        }
        if (
          current &&
          sameSkillFields(current, skill) &&
          fileKey(storedFiles.all(organizationId, skill.slug)) === fileKey(skill.files)
        ) {
          unchanged.push(skill.slug);
          continue;
        }
        const exposesPrivate = skill.visibility === "private" && current?.ownerId === null;
        if (exposesPrivate || isStoredNewer(current?.updatedAt, skill.updatedAt)) {
          skipped.push(skill.slug);
          continue;
        }
        upsert.run(
          organizationId,
          skill.slug,
          skill.name,
          skill.description,
          skill.body,
          skill.enabled ? 1 : 0,
          ownerFor(skill.visibility, viewerId) ?? null,
        );
        replaceFiles(organizationId, skill.slug, skill.files);
        syncSearch(organizationId, skill, current !== null);
      }
      const written = skills.length - skipped.length - unchanged.length;
      return { imported: written + unchanged.length, written, skipped, unchanged };
    }),
    "STORAGE_FAILED",
  );
