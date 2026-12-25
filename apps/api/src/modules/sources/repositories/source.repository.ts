import {
  attemptSync,
  type CreateSourceInput,
  fail,
  ok,
  type Result,
  type SourceConfig,
  type SourceStatus,
  type SourcesSummaryView,
  type SourceView,
} from "@runelay/shared";
import { db } from "@/db/connection";
import { googleSourceUrl } from "@/modules/catalog/constants/catalog.constants";
import { catalogByUrlHash } from "@/modules/catalog/utils/catalog-index";
import { grantedServices } from "@/modules/google/utils/google-scopes";
import { memoryVisibleTo } from "@/modules/memory-folders/utils/folder-access";
import type {
  InstalledSourceRow,
  OAuthState,
  Source,
  SourceKey,
  SourceRow,
  SourceStatusUpdate,
  SourceViewRow,
} from "@/modules/sources/types/source.types";
import { hashUrl } from "@/modules/sources/utils/url-hash";
import { SQL_NOW } from "@/shared/constants/sql.constants";
import { type SealContext, seal, unseal } from "@/shared/crypto";
import { visibilityColumn, visibleTo } from "@/shared/utils/visibility";

const COLUMNS =
  "organization_id AS organizationId, name, config, oauth, status, error, tool_count AS toolCount, enabled, updated_at AS updatedAt";

const VIEW_SELECT = `SELECT s.name, s.config, s.oauth, s.status, s.error, s.tool_count AS toolCount, s.enabled,
    s.connected_at AS connectedAt, s.updated_at AS updatedAt, json_extract(catalog.value, '$.icon') AS icon,
    json_extract(catalog.value, '$.auth') AS auth, json_extract(catalog.value, '$.tokenUrl') AS tokenUrl,
    s.owner_user_id AS ownerId, ${visibilityColumn("s")}, COALESCE(s.cache_ttl_seconds, 0) AS cacheTtlSeconds,
    (SELECT json_group_array(slug) FROM (
      SELECT sc.slug FROM source_context sc
      JOIN memories m ON m.organization_id = sc.organization_id AND m.slug = sc.slug
      WHERE sc.organization_id = s.organization_id AND sc.source_name = s.name AND sc.kind = 'memory' AND ${memoryVisibleTo("m")}
      ORDER BY sc.slug)) AS memories,
    (SELECT json_group_array(slug) FROM (
      SELECT sc.slug FROM source_context sc
      JOIN skills k ON k.organization_id = sc.organization_id AND k.slug = sc.slug
      WHERE sc.organization_id = s.organization_id AND sc.source_name = s.name AND sc.kind = 'skill' AND ${visibleTo("k")}
      ORDER BY sc.slug)) AS skills
  FROM sources s LEFT JOIN json_each(?) catalog ON catalog.key = s.url_hash`;

const sealedAt = (organizationId: string, name: string, column: "config" | "oauth"): SealContext => ({
  table: `sources.${column}`,
  row: name,
  organizationId,
});

const decryptView = (
  organizationId: string,
  { oauth: sealedOAuth, memories, skills, ...row }: SourceViewRow,
): Result<SourceView> => {
  const config = unseal<SourceConfig>(row.config, sealedAt(organizationId, row.name, "config"));
  if (config.error) return config;
  const oauth = unseal<OAuthState>(sealedOAuth, sealedAt(organizationId, row.name, "oauth"));
  if (oauth.error) return oauth;
  const view = {
    ...row,
    config: config.data,
    enabled: row.enabled === 1,
    oauthClientId: oauth.data.customClient?.clientId ?? null,
    oauthClientScopes: oauth.data.customClient?.scopes ?? [],
    context: { memories: JSON.parse(memories) as string[], skills: JSON.parse(skills) as string[] },
  };
  if (config.data.kind !== "google") return ok(view);
  const granted = oauth.data.google?.scopes ?? [];
  return ok({
    ...view,
    google: { email: oauth.data.google?.email ?? null, grantedServices: grantedServices(granted) },
  });
};

const urlHashOf = (config: SourceConfig) => {
  if (config.kind === "mcp") return hashUrl(config.url);
  return config.kind === "google" ? hashUrl(googleSourceUrl(config.services)) : null;
};

const decrypt = (row: SourceRow): Result<Source> => {
  const config = unseal<SourceConfig>(row.config, sealedAt(row.organizationId, row.name, "config"));
  if (config.error) return config;
  const oauth = unseal<OAuthState>(row.oauth, sealedAt(row.organizationId, row.name, "oauth"));
  if (oauth.error) return oauth;
  return ok({ ...row, config: config.data, oauth: oauth.data, enabled: row.enabled === 1 });
};

const write = (run: () => unknown): Result<null> => {
  const written = attemptSync(run, "STORAGE_FAILED");
  return written.error ? written : ok(null);
};

export const listSources = (organizationId: string, viewerId?: string | null): Result<Source[]> => {
  const rows = attemptSync(
    () =>
      viewerId === undefined
        ? db
            .query<SourceRow, [string]>(`SELECT ${COLUMNS} FROM sources WHERE organization_id = ? ORDER BY name`)
            .all(organizationId)
        : db
            .query<SourceRow, [string, string | null]>(
              `SELECT ${COLUMNS} FROM sources WHERE organization_id = ? AND ${visibleTo("sources")} ORDER BY name`,
            )
            .all(organizationId, viewerId),
    "STORAGE_FAILED",
  );
  if (rows.error) return rows;
  const sources: Source[] = [];
  for (const row of rows.data) {
    const source = decrypt(row);
    if (source.error) return source;
    sources.push(source.data);
  }
  return ok(sources);
};

export const listEnabledSources = (organizationId: string, viewerId: string | null) =>
  attemptSync(
    () =>
      db
        .query<Pick<Source, "organizationId" | "name" | "status" | "toolCount">, [string, string | null]>(
          `SELECT organization_id AS organizationId, name, status, tool_count AS toolCount
           FROM sources WHERE organization_id = ? AND enabled = 1 AND ${visibleTo("sources")} ORDER BY name`,
        )
        .all(organizationId, viewerId),
    "STORAGE_FAILED",
  );

export const listSourceViews = (
  organizationId: string,
  status?: SourceStatus,
  viewerId: string | null = null,
): Result<SourceView[]> => {
  const rows = attemptSync(
    () =>
      db
        .query<SourceViewRow, (string | null)[]>(
          `${VIEW_SELECT} WHERE s.organization_id = ? AND ${visibleTo("s")} AND (? IS NULL OR s.status = ?) ORDER BY s.name`,
        )
        .all(viewerId, viewerId, catalogByUrlHash(), organizationId, viewerId, status ?? null, status ?? null),
    "STORAGE_FAILED",
  );
  if (rows.error) return rows;
  const views: SourceView[] = [];
  for (const row of rows.data) {
    const view = decryptView(organizationId, row);
    if (view.error) return view;
    views.push(view.data);
  }
  return ok(views);
};

export const summarizeSources = (
  organizationId: string,
  viewerId: string | null = null,
): Result<SourcesSummaryView> => {
  const summary = attemptSync(
    () =>
      db
        .query<SourcesSummaryView, [string, string | null]>(
          `SELECT COUNT(*) AS total,
                  COALESCE(SUM(CASE WHEN enabled = 1 THEN tool_count ELSE 0 END), 0) AS tools,
                  COALESCE(SUM(CASE WHEN enabled = 1 AND status <> 'ok' THEN 1 ELSE 0 END), 0) AS attention
           FROM sources WHERE organization_id = ? AND ${visibleTo("sources")}`,
        )
        .get(organizationId, viewerId),
    "STORAGE_FAILED",
  );
  if (summary.error) return summary;
  return ok(summary.data ?? { total: 0, tools: 0, attention: 0 });
};

export const findSourceView = (
  { organizationId, name }: SourceKey,
  viewerId: string | null = null,
): Result<SourceView> => {
  const row = attemptSync(
    () =>
      db
        .query<SourceViewRow, (string | null)[]>(
          `${VIEW_SELECT} WHERE s.organization_id = ? AND s.name = ? AND ${visibleTo("s")}`,
        )
        .get(viewerId, viewerId, catalogByUrlHash(), organizationId, name, viewerId),
    "STORAGE_FAILED",
  );
  if (row.error) return row;
  if (!row.data) return fail("SOURCE_NOT_FOUND", `Conexão "${name}" não encontrada.`);
  return decryptView(organizationId, row.data);
};

export const listConnectedSourceNames = (
  organizationId: string,
  names: string[],
  viewerId: string | null,
): Result<Set<string>> => {
  const rows = attemptSync(
    () =>
      db
        .query<SourceRow, [string, string, string | null]>(
          `SELECT ${COLUMNS} FROM sources
           WHERE organization_id = ? AND name IN (SELECT value FROM json_each(?)) AND status = 'ok' AND ${visibleTo("sources")}`,
        )
        .all(organizationId, JSON.stringify(names), viewerId),
    "STORAGE_FAILED",
  );
  if (rows.error) return rows;
  return ok(new Set(rows.data.filter((row) => !decrypt(row).error).map(({ name }) => name)));
};

export const findSource = ({ organizationId, name }: SourceKey): Result<Source> => {
  const row = attemptSync(
    () =>
      db
        .query<SourceRow, [string, string]>(`SELECT ${COLUMNS} FROM sources WHERE organization_id = ? AND name = ?`)
        .get(organizationId, name),
    "STORAGE_FAILED",
  );
  if (row.error) return row;
  if (!row.data) return fail("SOURCE_NOT_FOUND", `Conexão "${name}" não encontrada.`);
  return decrypt(row.data);
};

export const isSourceHidden = ({ organizationId, name }: SourceKey, viewerId: string | null): Result<boolean> => {
  const row = attemptSync(
    () =>
      db
        .query<{ hidden: 0 | 1 }, [string | null, string, string]>(
          `SELECT (owner_user_id IS NOT NULL AND owner_user_id IS NOT ?) AS hidden FROM sources
           WHERE organization_id = ? AND name = ?`,
        )
        .get(viewerId, organizationId, name),
    "STORAGE_FAILED",
  );
  return row.error ? row : ok(row.data?.hidden === 1);
};

export const updateSourceOwner = ({ organizationId, name }: SourceKey, ownerId: string | null) =>
  write(() =>
    db
      .query("UPDATE sources SET owner_user_id = ? WHERE organization_id = ? AND name = ?")
      .run(ownerId, organizationId, name),
  );

export const updateSourcesOwner = (
  organizationId: string,
  names: string[],
  ownerId: string | null,
  viewerId: string | null,
  ownedOnly = false,
): Result<number> =>
  attemptSync(
    () =>
      db
        .query(
          `UPDATE sources SET owner_user_id = ?, updated_at = ${SQL_NOW}
           WHERE organization_id = ? AND name IN (SELECT value FROM json_each(?)) AND ${visibleTo("sources")}
             ${ownedOnly ? "AND owner_user_id IS NOT NULL" : ""}`,
        )
        .run(ownerId, organizationId, JSON.stringify(names), viewerId).changes,
    "STORAGE_FAILED",
  );

const INSERT_SQL = "INSERT INTO sources (organization_id, name, config, oauth, url_hash) VALUES (?, ?, ?, ?, ?)";

export const insertSource = (organizationId: string, { name, config }: CreateSourceInput): Result<null> => {
  const saved = attemptSync(
    () =>
      db
        .query(`${INSERT_SQL} ON CONFLICT(organization_id, name) DO NOTHING`)
        .run(
          organizationId,
          name,
          seal(config, sealedAt(organizationId, name, "config")),
          seal({}, sealedAt(organizationId, name, "oauth")),
          urlHashOf(config),
        ),
    "STORAGE_FAILED",
  );
  if (saved.error) return saved;
  return saved.data.changes ? ok(null) : fail("ALREADY_EXISTS", `Já existe uma conexão chamada "${name}".`);
};

const UPSERT_SQL = `${INSERT_SQL}
  ON CONFLICT(organization_id, name) DO UPDATE SET config = excluded.config, url_hash = excluded.url_hash,
  updated_at = ${SQL_NOW}`;

export const upsertSources = (organizationId: string, inputs: CreateSourceInput[]): Result<null> =>
  write(
    db.transaction(() => {
      const statement = db.query(UPSERT_SQL);
      for (const { name, config } of inputs) {
        statement.run(
          organizationId,
          name,
          seal(config, sealedAt(organizationId, name, "config")),
          seal({}, sealedAt(organizationId, name, "oauth")),
          urlHashOf(config),
        );
      }
    }),
  );

export const upsertSource = (organizationId: string, input: CreateSourceInput): Result<Source> => {
  const saved = upsertSources(organizationId, [input]);
  return saved.error ? saved : findSource({ organizationId, name: input.name });
};

export const updateOAuth = (key: SourceKey, patch: Partial<OAuthState>): Result<null> => {
  const current = findSource(key);
  if (current.error) return current;
  return write(() =>
    db
      .query("UPDATE sources SET oauth = ? WHERE organization_id = ? AND name = ?")
      .run(
        seal({ ...current.data.oauth, ...patch }, sealedAt(key.organizationId, key.name, "oauth")),
        key.organizationId,
        key.name,
      ),
  );
};

export const revokeGoogleGrant = (key: SourceKey, refreshToken: string, message: string): Result<null> => {
  const revoked = attemptSync(
    () =>
      db
        .transaction(() => {
          const current = findSource(key);
          if (current.error) return current;
          const { oauth } = current.data;
          if (oauth.tokens?.refresh_token !== refreshToken)
            return fail("OAUTH_FAILED", "A conexão do Google mudou. Tente de novo.");
          const cleared = {
            ...oauth,
            tokens: undefined,
            google: { ...oauth.google, scopes: [], expiresAt: undefined },
          };
          const { changes } = db
            .query(
              `UPDATE sources SET oauth = ?, status = 'needs_auth', error = ?, updated_at = ${SQL_NOW}
               WHERE organization_id = ? AND name = ?`,
            )
            .run(seal(cleared, sealedAt(key.organizationId, key.name, "oauth")), message, key.organizationId, key.name);
          return changes === 1 ? ok(null) : fail("STORAGE_FAILED");
        })
        .immediate(),
    "STORAGE_FAILED",
  );
  return revoked.error ? fail("STORAGE_FAILED") : revoked.data;
};

export const updateStatus = ({ organizationId, name }: SourceKey, { status, error, toolCount }: SourceStatusUpdate) =>
  write(() =>
    db
      .query(
        `UPDATE sources SET status = ?, error = ?, tool_count = COALESCE(?, tool_count), updated_at = ${SQL_NOW}
         WHERE organization_id = ? AND name = ?`,
      )
      .run(status, error, toolCount ?? null, organizationId, name),
  );

export const markConnected = ({ organizationId, name }: SourceKey) =>
  write(() =>
    db
      .query(`UPDATE sources SET connected_at = ${SQL_NOW} WHERE organization_id = ? AND name = ?`)
      .run(organizationId, name),
  );

export const updateCacheTtl = ({ organizationId, name }: SourceKey, ttlSeconds: number) =>
  write(() =>
    db
      .query("UPDATE sources SET cache_ttl_seconds = ? WHERE organization_id = ? AND name = ?")
      .run(ttlSeconds || null, organizationId, name),
  );

export const updateEnabled = ({ organizationId, name }: SourceKey, enabled: boolean) =>
  write(() =>
    db
      .query("UPDATE sources SET enabled = ? WHERE organization_id = ? AND name = ?")
      .run(enabled ? 1 : 0, organizationId, name),
  );

const resealAs = (organizationId: string, name: string, nextName: string, column: "config" | "oauth", blob: string) => {
  const value = unseal<unknown>(blob, sealedAt(organizationId, name, column));
  if (value.error) throw new Error(value.error.message);
  return seal(value.data, sealedAt(organizationId, nextName, column));
};

export const renameSource = ({ organizationId, name }: SourceKey, nextName: string) =>
  write(
    db.transaction(() => {
      const sealed = db
        .query<{ config: string; oauth: string }, [string, string]>(
          "SELECT config, oauth FROM sources WHERE organization_id = ? AND name = ?",
        )
        .get(organizationId, name);
      db.query(
        `UPDATE sources SET name = ?, config = COALESCE(?, config), oauth = COALESCE(?, oauth), updated_at = ${SQL_NOW}
         WHERE organization_id = ? AND name = ?`,
      ).run(
        nextName,
        sealed ? resealAs(organizationId, name, nextName, "config", sealed.config) : null,
        sealed ? resealAs(organizationId, name, nextName, "oauth", sealed.oauth) : null,
        organizationId,
        name,
      );
      db.query("UPDATE tool_calls SET source = ? WHERE organization_id = ? AND source = ?").run(
        nextName,
        organizationId,
        name,
      );
      db.query("UPDATE source_context SET source_name = ? WHERE organization_id = ? AND source_name = ?").run(
        nextName,
        organizationId,
        name,
      );
    }),
  );

export const deleteSource = ({ organizationId, name }: SourceKey) =>
  write(
    db.transaction(() => {
      db.query("DELETE FROM sources WHERE organization_id = ? AND name = ?").run(organizationId, name);
      db.query("DELETE FROM source_context WHERE organization_id = ? AND source_name = ?").run(organizationId, name);
      db.query("DELETE FROM tool_cache WHERE organization_id = ? AND source = ?").run(organizationId, name);
    }),
  );

export const rehashSourceUrls = (): Result<number> =>
  attemptSync(() => {
    const rows = db
      .query<{ organizationId: string; name: string; config: string; urlHash: string | null }, []>(
        "SELECT organization_id AS organizationId, name, config, url_hash AS urlHash FROM sources",
      )
      .all();
    const update = db.query("UPDATE sources SET url_hash = ? WHERE organization_id = ? AND name = ?");
    let changed = 0;
    db.transaction(() => {
      for (const row of rows) {
        const config = unseal<SourceConfig>(row.config, sealedAt(row.organizationId, row.name, "config"));
        if (config.error) continue;
        const urlHash = urlHashOf(config.data);
        if (urlHash === row.urlHash) continue;
        update.run(urlHash, row.organizationId, row.name);
        changed += 1;
      }
    })();
    return changed;
  }, "STORAGE_FAILED");

export const listInstalledByUrlHash = (organizationId: string, hashes: string[]): Result<InstalledSourceRow[]> =>
  attemptSync(
    () =>
      db
        .query<InstalledSourceRow, [string, string]>(
          `SELECT url_hash AS urlHash, MIN(name) AS name, status FROM sources
           WHERE organization_id = ? AND url_hash IN (SELECT value FROM json_each(?))
           GROUP BY url_hash`,
        )
        .all(organizationId, JSON.stringify(hashes)),
    "STORAGE_FAILED",
  );
