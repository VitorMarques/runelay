import { beforeAll, expect, test } from "bun:test";
import { db } from "@/db/connection";
import { backfillApiKeyOwners, findApiKeyOwner } from "@/modules/api-keys/repositories/api-key.repository";
import { call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { joinTeam } from "../../../../test/team-helpers";

let account: TestAccount;

const memory = (slug: string) => ({ slug, name: slug, type: "project", body: "x" });

const dropOwner = (keyId: string) => db.query("DELETE FROM api_key_owners WHERE key_id = ?").run(keyId);

beforeAll(async () => {
  account = await signUp("Backfill Owners");
});

test("a key left without an owner by an upgrade goes to the only member of the organization", async () => {
  const legacy = await createApiKey(account, "legacy@laptop");
  dropOwner(legacy.id);
  expect(findApiKeyOwner(legacy.id).data).toBeNull();
  const denied = await call("/v1/memories", {
    method: "POST",
    bearer: legacy.key,
    json: memory("backfill-denied"),
  });
  expect(denied.status).toBe(403);

  expect(backfillApiKeyOwners().error).toBeNull();

  expect(findApiKeyOwner(legacy.id).data).toBe(account.userId);
  const allowed = await call("/v1/memories", {
    method: "POST",
    bearer: legacy.key,
    json: memory("backfill-allowed"),
  });
  expect(allowed.status).toBe(201);
});

test("backfill keeps owners that already exist", async () => {
  const owned = await createApiKey(account, "owned@laptop");
  const other = "someone-else";
  db.query("UPDATE api_key_owners SET user_id = ? WHERE key_id = ?").run(other, owned.id);
  backfillApiKeyOwners();
  expect(
    db
      .query<{ userId: string }, [string]>("SELECT user_id AS userId FROM api_key_owners WHERE key_id = ?")
      .get(owned.id)?.userId,
  ).toBe(other);
});

const recordCall = (organizationId: string, keyId: string) =>
  db
    .query(
      "INSERT INTO tool_calls (organization_id, api_key_id, source, tool, ok, duration_ms) VALUES (?, ?, 'linear', 'search', 1, 1)",
    )
    .run(organizationId, keyId);

const callersOf = (keyId: string) =>
  db
    .query<{ userId: string | null }, [string]>("SELECT caller_user_id AS userId FROM tool_calls WHERE api_key_id = ?")
    .all(keyId)
    .map(({ userId }) => userId);

test("backfill gives the earlier calls of the key to its new owner", async () => {
  const legacy = await createApiKey(account, "busy@laptop");
  dropOwner(legacy.id);
  recordCall(account.organizationId, legacy.id);
  recordCall(account.organizationId, "unknown-key");
  backfillApiKeyOwners();
  expect(callersOf(legacy.id)).toEqual([account.userId]);
  expect(callersOf("unknown-key")).toEqual([null]);
});

test("a key of a team with more people stays without an owner", async () => {
  const lead = await signUp("Backfill Team");
  await joinTeam(lead, "Backfill Mate");
  const legacy = await createApiKey(lead, "team@laptop");
  dropOwner(legacy.id);
  recordCall(lead.organizationId, legacy.id);
  backfillApiKeyOwners();
  expect(findApiKeyOwner(legacy.id).data).toBeNull();
  expect(callersOf(legacy.id)).toEqual([null]);
  const denied = await call("/v1/memories", { method: "POST", bearer: legacy.key, json: memory("team-denied") });
  expect(denied.status).toBe(403);
});
