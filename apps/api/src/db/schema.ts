import { SQL_NOW } from "@/shared/constants/sql.constants";

export const MIGRATIONS = [
  `CREATE TABLE sources (
    organization_id TEXT NOT NULL,
    name TEXT NOT NULL,
    config TEXT NOT NULL,
    oauth TEXT NOT NULL,
    url_hash TEXT,
    status TEXT NOT NULL DEFAULT 'idle',
    error TEXT,
    tool_count INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    connected_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    PRIMARY KEY (organization_id, name)
  )`,
  "CREATE INDEX sources_url_hash ON sources (organization_id, url_hash)",
  `CREATE TABLE tool_calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id TEXT NOT NULL,
    api_key_id TEXT,
    source TEXT NOT NULL,
    tool TEXT NOT NULL,
    ok INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${SQL_NOW})
  )`,
  "CREATE INDEX tool_calls_organization_created ON tool_calls (organization_id, created_at)",
  `CREATE TABLE memories (
    organization_id TEXT NOT NULL,
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL,
    body TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    updated_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    PRIMARY KEY (organization_id, slug)
  )`,
  "CREATE INDEX memories_organization_updated ON memories (organization_id, updated_at)",
  `CREATE TABLE memory_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id TEXT NOT NULL,
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${SQL_NOW})
  )`,
  "CREATE INDEX memory_versions_slug ON memory_versions (organization_id, slug, id)",
  `CREATE TABLE memory_links (
    organization_id TEXT NOT NULL,
    from_slug TEXT NOT NULL,
    to_slug TEXT NOT NULL,
    PRIMARY KEY (organization_id, from_slug, to_slug)
  )`,
  "CREATE INDEX memory_links_to ON memory_links (organization_id, to_slug)",
  `CREATE VIRTUAL TABLE memories_fts USING fts5(
    slug, name, description, body, organization_id UNINDEXED,
    tokenize = 'unicode61 remove_diacritics 2'
  )`,
  `CREATE TABLE skills (
    organization_id TEXT NOT NULL,
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    updated_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    PRIMARY KEY (organization_id, slug)
  )`,
  `CREATE TABLE skill_files (
    organization_id TEXT NOT NULL,
    skill_slug TEXT NOT NULL,
    path TEXT NOT NULL,
    content TEXT NOT NULL,
    size INTEGER NOT NULL,
    PRIMARY KEY (organization_id, skill_slug, path)
  )`,
  `CREATE VIRTUAL TABLE skills_fts USING fts5(
    slug, name, description, body, organization_id UNINDEXED,
    tokenize = 'unicode61 remove_diacritics 2'
  )`,
  `CREATE TABLE IF NOT EXISTS api_key_secrets (
    key_id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    sealed TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS audit_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id TEXT NOT NULL,
    api_key_id TEXT,
    method TEXT NOT NULL,
    path TEXT NOT NULL,
    status INTEGER NOT NULL,
    ip TEXT,
    created_at TEXT NOT NULL DEFAULT (${SQL_NOW})
  )`,
  "CREATE INDEX IF NOT EXISTS audit_events_key_created ON audit_events (api_key_id, created_at)",
  "CREATE INDEX IF NOT EXISTS tool_calls_key_created ON tool_calls (api_key_id, created_at)",
  `CREATE TABLE IF NOT EXISTS cli_auth_requests (
    code TEXT PRIMARY KEY,
    poll_token_hash TEXT NOT NULL UNIQUE,
    device TEXT NOT NULL,
    organization_id TEXT,
    api_key TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${SQL_NOW})
  )`,
  "CREATE INDEX IF NOT EXISTS cli_auth_requests_expires ON cli_auth_requests (expires_at)",
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (${SQL_NOW})
  )`,
  "ALTER TABLE sources ADD COLUMN owner_user_id TEXT",
  "ALTER TABLE memories ADD COLUMN owner_user_id TEXT",
  "ALTER TABLE skills ADD COLUMN owner_user_id TEXT",
  `CREATE TABLE IF NOT EXISTS source_context (
    organization_id TEXT NOT NULL,
    source_name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('memory', 'skill')),
    slug TEXT NOT NULL,
    PRIMARY KEY (organization_id, source_name, kind, slug)
  )`,
  "CREATE INDEX IF NOT EXISTS source_context_slug ON source_context (organization_id, kind, slug)",
  `CREATE TABLE IF NOT EXISTS api_key_owners (
    key_id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    user_id TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS api_key_owners_user ON api_key_owners (organization_id, user_id)",
  `CREATE TABLE IF NOT EXISTS organization_invites (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    organization_id TEXT NOT NULL,
    role TEXT NOT NULL,
    created_by TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    created_at TEXT NOT NULL DEFAULT (${SQL_NOW})
  )`,
  "CREATE INDEX IF NOT EXISTS organization_invites_organization ON organization_invites (organization_id, expires_at)",
  `CREATE TABLE IF NOT EXISTS memory_folders (
    organization_id TEXT NOT NULL,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    parent_id TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    updated_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    PRIMARY KEY (organization_id, id)
  )`,
  "CREATE UNIQUE INDEX IF NOT EXISTS memory_folders_name ON memory_folders (organization_id, COALESCE(parent_id, ''), name COLLATE NOCASE)",
  "ALTER TABLE memories ADD COLUMN folder_id TEXT",
  "CREATE INDEX IF NOT EXISTS memories_folder ON memories (organization_id, folder_id)",
  `CREATE TABLE IF NOT EXISTS organization_roles (
    organization_id TEXT NOT NULL,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    permissions TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    updated_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    PRIMARY KEY (organization_id, id)
  )`,
  "CREATE UNIQUE INDEX IF NOT EXISTS organization_roles_name ON organization_roles (organization_id, name COLLATE NOCASE)",
  "ALTER TABLE organization_roles ADD COLUMN icon TEXT NOT NULL DEFAULT 'shield'",
  "ALTER TABLE organization_roles ADD COLUMN color TEXT NOT NULL DEFAULT 'blue'",
  "ALTER TABLE organization_invites ADD COLUMN label TEXT",
  "DROP TABLE IF EXISTS api_key_secrets",
  "ALTER TABLE organization_invites ADD COLUMN email TEXT",
  "ALTER TABLE cli_auth_requests ADD COLUMN ip TEXT",
  "ALTER TABLE cli_auth_requests ADD COLUMN user_agent TEXT",
  `CREATE TABLE IF NOT EXISTS user_secrets (
    organization_id TEXT NOT NULL,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    sealed TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    updated_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    PRIMARY KEY (organization_id, id)
  )`,
  "CREATE UNIQUE INDEX IF NOT EXISTS user_secrets_name ON user_secrets (organization_id, owner_id, name)",
  `CREATE TABLE IF NOT EXISTS user_secret_grants (
    organization_id TEXT NOT NULL,
    secret_id TEXT NOT NULL,
    api_key_id TEXT NOT NULL,
    PRIMARY KEY (organization_id, secret_id, api_key_id)
  )`,
  "CREATE INDEX IF NOT EXISTS user_secret_grants_key ON user_secret_grants (organization_id, api_key_id)",
  `CREATE TABLE IF NOT EXISTS tool_policies (
    organization_id TEXT NOT NULL,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    source TEXT NOT NULL,
    tool TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('allow', 'deny', 'approve')),
    conditions TEXT NOT NULL DEFAULT '[]',
    position INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    updated_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    PRIMARY KEY (organization_id, id)
  )`,
  "CREATE INDEX IF NOT EXISTS tool_policies_position ON tool_policies (organization_id, position)",
  `CREATE TABLE IF NOT EXISTS tool_approvals (
    organization_id TEXT NOT NULL,
    id TEXT NOT NULL,
    policy_id TEXT NOT NULL,
    source TEXT NOT NULL,
    tool TEXT NOT NULL,
    args TEXT NOT NULL,
    args_hash TEXT NOT NULL,
    requested_by TEXT,
    api_key_id TEXT,
    status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied', 'used', 'expired')),
    decided_by TEXT,
    decided_at TEXT,
    reason TEXT,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    PRIMARY KEY (organization_id, id)
  )`,
  "CREATE INDEX IF NOT EXISTS tool_approvals_status ON tool_approvals (organization_id, status, created_at)",
  "CREATE INDEX IF NOT EXISTS tool_approvals_key ON tool_approvals (organization_id, source, tool, args_hash)",
  "ALTER TABLE tool_approvals ADD COLUMN decided_by_api_key_id TEXT",
  "ALTER TABLE sources ADD COLUMN cache_ttl_seconds INTEGER",
  "ALTER TABLE tool_calls ADD COLUMN cached INTEGER",
  `CREATE TABLE IF NOT EXISTS tool_cache (
    organization_id TEXT NOT NULL,
    key TEXT NOT NULL,
    source TEXT NOT NULL,
    tool TEXT NOT NULL,
    value TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${SQL_NOW}),
    PRIMARY KEY (organization_id, key)
  )`,
  "CREATE INDEX IF NOT EXISTS tool_cache_source ON tool_cache (organization_id, source)",
  "CREATE INDEX IF NOT EXISTS tool_cache_expires ON tool_cache (organization_id, expires_at)",
  `UPDATE organization_roles SET permissions = json_insert(permissions, '$[#]', 'connections.write')
   WHERE CASE WHEN json_valid(permissions) THEN json_type(permissions) = 'array'
     AND NOT EXISTS (SELECT 1 FROM json_each(organization_roles.permissions) WHERE value = 'connections.write')
     ELSE 0 END`,
  "ALTER TABLE tool_calls ADD COLUMN caller_user_id TEXT",
  `UPDATE tool_calls SET caller_user_id = (
    SELECT o.user_id FROM api_key_owners o
    WHERE o.key_id = tool_calls.api_key_id AND o.organization_id = tool_calls.organization_id
  ) WHERE api_key_id IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS agent_output_usage (
    organization_id TEXT NOT NULL,
    day TEXT NOT NULL,
    api_key_id TEXT NOT NULL DEFAULT '',
    user_id TEXT NOT NULL DEFAULT '',
    responses INTEGER NOT NULL DEFAULT 0,
    chars INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (organization_id, day, api_key_id, user_id)
  )`,
  "ALTER TABLE memory_folders ADD COLUMN role_ids TEXT",
  "ALTER TABLE tool_calls ADD COLUMN folder_id TEXT",
  "ALTER TABLE tool_calls ADD COLUMN private_owner_id TEXT",
  `UPDATE tool_calls SET private_owner_id = CASE source
     WHEN 'memories' THEN (SELECT m.owner_user_id FROM memories m
       WHERE m.organization_id = tool_calls.organization_id AND m.slug = tool_calls.tool)
     ELSE (SELECT s.owner_user_id FROM skills s
       WHERE s.organization_id = tool_calls.organization_id AND s.slug = tool_calls.tool) END
   WHERE source IN ('memories', 'skills')`,
  "CREATE INDEX IF NOT EXISTS memories_pinned ON memories (organization_id, name, folder_id) WHERE pinned = 1",
  "CREATE INDEX IF NOT EXISTS tool_cache_created ON tool_cache (organization_id, created_at)",
];
