import { beforeAll, describe, expect, test } from "bun:test";
import type { GrantedSecretView, SecretView } from "@runelay/shared";
import { db } from "@/db/connection";
import { readGrantedSecret } from "@/modules/secrets/services/secret.service";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { joinTeam, memberIdOf } from "../../../../test/team-helpers";

const VALUE = "hunter2-test-login";

let account: TestAccount;
let key: { id: string; key: string };

const createSecretAs = async (owner: TestAccount, name: string, apiKeyIds: string[] = [], value = VALUE) => {
  const response = await call("/v1/secrets", {
    method: "POST",
    cookie: owner.cookie,
    json: { name, value, apiKeyIds },
  });
  return { response, ...(await body<SecretView>(response)) };
};

const createSecret = (name: string, apiKeyIds: string[] = [], value = VALUE) =>
  createSecretAs(account, name, apiKeyIds, value);

beforeAll(async () => {
  account = await signUp("Segredos");
  key = await createApiKey(account, "agente");
});

describe("secrets with a session", () => {
  test("creates a secret sealed at rest and never returns its value", async () => {
    const { response, data } = await createSecret("staging-login", [key.id]);
    expect(response.status).toBe(201);
    expect(data).toMatchObject({ name: "staging-login", apiKeyIds: [key.id], ownerId: account.userId });
    expect(JSON.stringify(data)).not.toContain(VALUE);
    const stored = db.query<{ sealed: string }, [string]>("SELECT sealed FROM user_secrets WHERE id = ?").get(data.id);
    expect(stored?.sealed).toBeDefined();
    expect(stored?.sealed).not.toContain(VALUE);
    const list = await call("/v1/secrets", { cookie: account.cookie });
    expect(list.status).toBe(200);
    const text = await list.text();
    expect(text).not.toContain(VALUE);
    expect(text).not.toContain("sealed");
    const listed = (JSON.parse(text) as { data: SecretView[] }).data.find((secret) => secret.id === data.id);
    expect(listed).toMatchObject({ name: "staging-login", apiKeyIds: [key.id] });
  });

  test("rejects a duplicate name and unknown api keys", async () => {
    await createSecret("duplicated");
    const again = await createSecret("duplicated");
    expect(again.response.status).toBe(409);
    expect(again.error?.code).toBe("ALREADY_EXISTS");
    const other = await signUp("Outra");
    const foreign = await createApiKey(other, "alheia");
    const unknown = await createSecret("foreign-key", [foreign.id]);
    expect(unknown.response.status).toBe(404);
    expect(unknown.error?.code).toBe("API_KEY_NOT_FOUND");
  });

  test("rotates the value and grants without echoing the value", async () => {
    const { data } = await createSecret("rotating", [key.id]);
    const before = db.query<{ sealed: string }, [string]>("SELECT sealed FROM user_secrets WHERE id = ?").get(data.id);
    const response = await call(`/v1/secrets/${data.id}`, {
      method: "PATCH",
      cookie: account.cookie,
      json: { value: "rotated-value", apiKeyIds: [] },
    });
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain("rotated-value");
    expect((JSON.parse(text) as { data: SecretView }).data.apiKeyIds).toEqual([]);
    const after = db.query<{ sealed: string }, [string]>("SELECT sealed FROM user_secrets WHERE id = ?").get(data.id);
    expect(after?.sealed).not.toBe(before?.sealed);
    const missing = await call("/v1/secrets/nope", {
      method: "PATCH",
      cookie: account.cookie,
      json: { apiKeyIds: [] },
    });
    expect(missing.status).toBe(404);
    expect((await body(missing)).error?.code).toBe("SECRET_NOT_FOUND");
  });

  test("renames a secret without re-sealing and keeps the value readable", async () => {
    const { data } = await createSecret("old-name", [key.id]);
    await createSecret("taken-name");
    const before = db.query<{ sealed: string }, [string]>("SELECT sealed FROM user_secrets WHERE id = ?").get(data.id);
    const renamed = await call(`/v1/secrets/${data.id}`, {
      method: "PATCH",
      cookie: account.cookie,
      json: { name: "new-name" },
    });
    expect(renamed.status).toBe(200);
    expect((await body<SecretView>(renamed)).data).toMatchObject({
      id: data.id,
      name: "new-name",
      apiKeyIds: [key.id],
    });
    const after = db.query<{ sealed: string }, [string]>("SELECT sealed FROM user_secrets WHERE id = ?").get(data.id);
    expect(after?.sealed).toBe(before?.sealed);
    expect(readGrantedSecret(account.organizationId, key.id, "new-name").data).toEqual({
      name: "new-name",
      value: VALUE,
    });
    expect(readGrantedSecret(account.organizationId, key.id, "old-name").data).toBeNull();
    const same = await call(`/v1/secrets/${data.id}`, {
      method: "PATCH",
      cookie: account.cookie,
      json: { name: "new-name" },
    });
    expect(same.status).toBe(200);
    const conflict = await call(`/v1/secrets/${data.id}`, {
      method: "PATCH",
      cookie: account.cookie,
      json: { name: "taken-name" },
    });
    expect(conflict.status).toBe(409);
    expect((await body(conflict)).error?.code).toBe("ALREADY_EXISTS");
    const invalid = await call(`/v1/secrets/${data.id}`, {
      method: "PATCH",
      cookie: account.cookie,
      json: { name: "Not Valid" },
    });
    expect(invalid.status).toBe(400);
  });

  test("deletes a secret with its grants", async () => {
    const { data } = await createSecret("to-delete", [key.id]);
    const deleted = await call(`/v1/secrets/${data.id}`, { method: "DELETE", cookie: account.cookie });
    expect(deleted.status).toBe(200);
    expect(db.query("SELECT 1 FROM user_secrets WHERE id = ?").get(data.id)).toBeNull();
    expect(db.query("SELECT 1 FROM user_secret_grants WHERE secret_id = ?").get(data.id)).toBeNull();
    const again = await call(`/v1/secrets/${data.id}`, { method: "DELETE", cookie: account.cookie });
    expect(again.status).toBe(404);
  });

  test("revoking an api key drops its grants", async () => {
    const doomed = await createApiKey(account, "revogada");
    const { data } = await createSecret("granted-then-revoked", [doomed.id]);
    await call(`/v1/api-keys/${doomed.id}`, { method: "DELETE", cookie: account.cookie });
    expect(db.query("SELECT 1 FROM user_secret_grants WHERE api_key_id = ?").get(doomed.id)).toBeNull();
    const list = (await body<SecretView[]>(await call("/v1/secrets", { cookie: account.cookie }))).data;
    expect(list.find((secret) => secret.id === data.id)?.apiKeyIds).toEqual([]);
  });

  test("any member manages their own secrets without a special permission", async () => {
    const member = await joinTeam(account, "Membro");
    const memberKey = await createApiKey(member, "membro");
    const created = await createSecretAs(member, "member-own", [memberKey.id]);
    expect(created.response.status).toBe(201);
    expect(created.data).toMatchObject({ ownerId: member.userId, apiKeyIds: [memberKey.id] });
    const list = await body<SecretView[]>(await call("/v1/secrets", { cookie: member.cookie }));
    expect(list.data.map(({ name }) => name)).toEqual(["member-own"]);
  });
});

describe("secrets are personal", () => {
  let owner: TestAccount;
  let member: TestAccount;
  let ownerKey: { id: string; key: string };
  let memberKey: { id: string; key: string };

  beforeAll(async () => {
    owner = await signUp("Dona");
    member = await joinTeam(owner, "Colega");
    ownerKey = await createApiKey(owner, "dona");
    memberKey = await createApiKey(member, "colega");
  });

  test("a member never sees, patches or deletes someone else's secret", async () => {
    const { data } = await createSecretAs(owner, "owner-only", [ownerKey.id]);
    const list = await body<SecretView[]>(await call("/v1/secrets", { cookie: member.cookie }));
    expect(list.data.some(({ id }) => id === data.id)).toBe(false);
    const attempts = [
      call(`/v1/secrets/${data.id}`, { method: "PATCH", cookie: member.cookie, json: { value: "stolen" } }),
      call(`/v1/secrets/${data.id}`, { method: "PATCH", cookie: member.cookie, json: { name: "renamed" } }),
      call(`/v1/secrets/${data.id}`, { method: "DELETE", cookie: member.cookie }),
    ];
    for (const response of await Promise.all(attempts)) {
      expect(response.status).toBe(404);
      expect((await body(response)).error?.code).toBe("SECRET_NOT_FOUND");
    }
    expect(readGrantedSecret(owner.organizationId, ownerKey.id, "owner-only").data).toEqual({
      name: "owner-only",
      value: VALUE,
    });
  });

  test("a member cannot grant someone else's secret, not even to their own key", async () => {
    const { data } = await createSecretAs(owner, "owner-grant", []);
    for (const apiKeyIds of [[memberKey.id], [ownerKey.id]]) {
      const response = await call(`/v1/secrets/${data.id}`, {
        method: "PATCH",
        cookie: member.cookie,
        json: { apiKeyIds },
      });
      expect(response.status).toBe(404);
    }
    expect(db.query("SELECT 1 FROM user_secret_grants WHERE secret_id = ?").get(data.id)).toBeNull();
  });

  test("an owner cannot grant their secret to another member's key", async () => {
    const created = await createSecretAs(owner, "owner-to-member", [memberKey.id]);
    expect(created.response.status).toBe(400);
    expect(created.error?.code).toBe("INVALID_INPUT");
    const { data } = await createSecretAs(owner, "owner-patch-member", []);
    const patched = await call(`/v1/secrets/${data.id}`, {
      method: "PATCH",
      cookie: owner.cookie,
      json: { apiKeyIds: [ownerKey.id, memberKey.id] },
    });
    expect(patched.status).toBe(400);
    expect((await body(patched)).error?.code).toBe("INVALID_INPUT");
    expect(db.query("SELECT 1 FROM user_secret_grants WHERE secret_id = ?").get(data.id)).toBeNull();
  });

  test("a grant row to someone else's key never reveals the secret", async () => {
    const { data } = await createSecretAs(owner, "forced-grant", [ownerKey.id]);
    db.query("INSERT INTO user_secret_grants (organization_id, secret_id, api_key_id) VALUES (?, ?, ?)").run(
      owner.organizationId,
      data.id,
      memberKey.id,
    );
    expect(readGrantedSecret(owner.organizationId, memberKey.id, "forced-grant").data).toBeNull();
    const granted = await body<GrantedSecretView[]>(await call("/v1/secrets/granted", { bearer: memberKey.key }));
    expect(granted.data.some(({ name }) => name === "forced-grant")).toBe(false);
  });

  test("two members can each own a secret with the same name", async () => {
    const mine = await createSecretAs(owner, "staging-login", [ownerKey.id], "owner-value");
    const theirs = await createSecretAs(member, "staging-login", [memberKey.id], "member-value");
    expect(mine.response.status).toBe(201);
    expect(theirs.response.status).toBe(201);
    expect(readGrantedSecret(owner.organizationId, ownerKey.id, "staging-login").data?.value).toBe("owner-value");
    expect(readGrantedSecret(owner.organizationId, memberKey.id, "staging-login").data?.value).toBe("member-value");
  });

  test("removing a member deletes their secrets and grants", async () => {
    const leaver = await joinTeam(owner, "Saindo");
    const leaverKey = await createApiKey(leaver, "saindo");
    const { data } = await createSecretAs(leaver, "leaver-secret", [leaverKey.id]);
    const removed = await call(`/v1/organizations/members/${await memberIdOf(owner, leaver)}`, {
      method: "DELETE",
      cookie: owner.cookie,
    });
    expect(removed.status).toBe(200);
    expect(db.query("SELECT 1 FROM user_secrets WHERE id = ?").get(data.id)).toBeNull();
    expect(db.query("SELECT 1 FROM user_secret_grants WHERE secret_id = ?").get(data.id)).toBeNull();
  });
});

describe("secrets with an api key", () => {
  test("every route refuses api keys with 403", async () => {
    const { data } = await createSecret("key-proof", [key.id]);
    const attempts = [
      call("/v1/secrets", { bearer: key.key }),
      call("/v1/secrets", { method: "POST", bearer: key.key, json: { name: "from-key", value: "x", apiKeyIds: [] } }),
      call(`/v1/secrets/${data.id}`, { method: "PATCH", bearer: key.key, json: { value: "x" } }),
      call(`/v1/secrets/${data.id}`, { method: "DELETE", bearer: key.key }),
    ];
    for (const response of await Promise.all(attempts)) {
      expect(response.status).toBe(403);
      const text = await response.text();
      expect(text).not.toContain(VALUE);
      expect((JSON.parse(text) as { error: { code: string } }).error.code).toBe("FORBIDDEN");
    }
    expect(
      db
        .query("SELECT 1 FROM user_secrets WHERE organization_id = ? AND name = 'from-key'")
        .get(account.organizationId),
    ).toBeNull();
    expect(db.query("SELECT 1 FROM user_secrets WHERE id = ?").get(data.id)).not.toBeNull();
  });
});

describe("granted secret names", () => {
  test("an api key lists only the names granted to it, never values", async () => {
    const own = await createApiKey(account, "lista");
    await createSecret("granted-a", [own.id]);
    await createSecret("granted-b", [own.id, key.id]);
    await createSecret("granted-other", [key.id]);
    const response = await call("/v1/secrets/granted", { bearer: own.key });
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain(VALUE);
    expect(text).not.toContain("sealed");
    const { data } = JSON.parse(text) as { data: GrantedSecretView[] };
    expect(data.map(({ name }) => name)).toEqual(["granted-a", "granted-b"]);
    for (const item of data) expect(Object.keys(item).sort()).toEqual(["name", "updatedAt"]);
  });

  test("a session caller is refused with 403", async () => {
    const response = await call("/v1/secrets/granted", { cookie: account.cookie });
    expect(response.status).toBe(403);
    expect((await body(response)).error?.code).toBe("FORBIDDEN");
  });
});
