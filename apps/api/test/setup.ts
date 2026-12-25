import { afterAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const parentRoot = tmpdir();
const temporaryRoot = mkdtempSync(join(parentRoot, "runelay-test-"));
if (process.env.RUNELAY_TEST_PARENT_DIR !== parentRoot) {
  afterAll(() => rmSync(temporaryRoot, { recursive: true, force: true }));
}

process.env.TMPDIR = temporaryRoot;
process.env.TEMP = temporaryRoot;
process.env.TMP = temporaryRoot;
process.env.RUNELAY_SECRET = "test-secret-0123456789abcdef0123456789abcdef";
process.env.RUNELAY_DATA = join(temporaryRoot, "data");
process.env.RUNELAY_SETUP_TOKEN = "test-setup-token-0123";
process.env.PUBLIC_URL = "http://localhost:4312";
process.env.ALLOW_SIGNUP = "true";
process.env.RUNELAY_TRUSTED_PROXY = "1";
process.env.RUNELAY_COMMUNITY_CATALOG = "false";
process.env.GITHUB_CLIENT_ID = "test-github-client";
process.env.GITHUB_CLIENT_SECRET = "test-github-secret";
process.env.WEB_DIST = join(import.meta.dir, "fixtures/web");

const { migrateAuth } = await import("@/modules/auth/lib/migrate-auth");
await migrateAuth();
