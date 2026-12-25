import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env } from "@/config/env";
import { BUSY_TIMEOUT_MS, DATABASE_FILE, LEGACY_DATABASE_FILE } from "@/db/constants";
import { MIGRATIONS } from "@/db/schema";

const originalData = env.RUNELAY_DATA;

afterEach(() => {
  env.RUNELAY_DATA = originalData;
});

const loadConnection = (tag: string): Promise<typeof import("../connection")> => import(`../connection.ts?case=${tag}`);

const freshDir = () => mkdtempSync(join(tmpdir(), "runelay-connection-"));

test("refuses a database that still uses the schema without organizations", async () => {
  const dir = freshDir();
  const old = new Database(join(dir, DATABASE_FILE), { create: true });
  old.run("CREATE TABLE sources (id TEXT PRIMARY KEY)");
  old.close();
  env.RUNELAY_DATA = dir;
  expect(loadConnection("legacy-schema")).rejects.toThrow(dir);
});

test("creates the database private to the owner with secure delete on", async () => {
  const dir = join(freshDir(), "nested");
  env.RUNELAY_DATA = dir;
  const module = await loadConnection("private-file");
  module.db.run("CREATE TABLE marker (id INTEGER)");
  expect(statSync(dir).mode & 0o777).toBe(0o700);
  expect(statSync(join(dir, DATABASE_FILE)).mode & 0o777).toBe(0o600);
  expect(statSync(join(dir, `${DATABASE_FILE}-wal`)).mode & 0o777).toBe(0o600);
  const pragma = module.db.query<{ secure_delete: number }, []>("PRAGMA secure_delete").get();
  expect(pragma?.secure_delete).toBe(1);
  module.db.close();
});

test("waits a short time for a lock held by another process instead of failing at once", async () => {
  env.RUNELAY_DATA = freshDir();
  const module = await loadConnection("busy-timeout");
  const pragma = module.db.query<{ timeout: number }, []>("PRAGMA busy_timeout").get();
  expect(pragma?.timeout).toBe(BUSY_TIMEOUT_MS);
  expect(BUSY_TIMEOUT_MS).toBeGreaterThan(0);
  module.db.close();
});

test("tightens the permissions of an existing database", async () => {
  const dir = freshDir();
  const existing = new Database(join(dir, DATABASE_FILE), { create: true });
  existing.run("PRAGMA journal_mode = WAL");
  existing.run("CREATE TABLE marker (id INTEGER)");
  chmodSync(join(dir, DATABASE_FILE), 0o644);
  env.RUNELAY_DATA = dir;
  const module = await loadConnection("tighten-existing");
  expect(statSync(join(dir, DATABASE_FILE)).mode & 0o777).toBe(0o600);
  module.db.close();
  existing.close();
});

test("renames the legacy database file and its wal sidecar", async () => {
  const dir = freshDir();
  const legacy = new Database(join(dir, LEGACY_DATABASE_FILE), { create: true });
  legacy.run("CREATE TABLE marker (id INTEGER)");
  legacy.close();
  writeFileSync(join(dir, `${LEGACY_DATABASE_FILE}-wal`), "");
  env.RUNELAY_DATA = dir;
  const module = await loadConnection("legacy-file");
  expect(existsSync(join(dir, DATABASE_FILE))).toBe(true);
  expect(existsSync(join(dir, LEGACY_DATABASE_FILE))).toBe(false);
  const marker = module.db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE name = 'marker'").get();
  expect(marker?.name).toBe("marker");
  module.db.close();
});

test("existing custom roles receive connections.write once", async () => {
  const dir = freshDir();
  const version = MIGRATIONS.findIndex((sql) => sql.startsWith("UPDATE organization_roles SET permissions"));
  const old = new Database(join(dir, DATABASE_FILE), { create: true });
  for (const sql of MIGRATIONS.slice(0, version)) old.run(sql);
  old.run(`PRAGMA user_version = ${version}`);
  const insert = old.query(
    "INSERT INTO organization_roles (organization_id, id, name, permissions) VALUES (?, ?, ?, ?)",
  );
  insert.run("org", "role_empty", "Empty", "[]");
  insert.run("org", "role_some", "Some", '["memories.write"]');
  insert.run("org", "role_has", "Has", '["connections.write","skills.write"]');
  insert.run("org", "role_malformed", "Malformed", '["memories.write"');
  old.close();
  env.RUNELAY_DATA = dir;
  const module = await loadConnection("roles-connections-write");
  const rows = module.db
    .query<{ id: string; permissions: string }, []>("SELECT id, permissions FROM organization_roles ORDER BY id")
    .all();
  expect(rows.map(({ id, permissions }) => [id, permissions])).toEqual([
    ["role_empty", '["connections.write"]'],
    ["role_has", '["connections.write","skills.write"]'],
    ["role_malformed", '["memories.write"'],
    ["role_some", '["memories.write","connections.write"]'],
  ]);
  module.db.close();
});
