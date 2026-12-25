import { beforeEach, expect, test } from "bun:test";
import { env } from "@/config/env";
import { db } from "@/db/connection";
import { createAccount } from "./account-helpers";
import { body, call, createApiKey, resetDatabase, signUp, type TestAccount } from "./helpers";

type Row = Record<string, unknown>;

const rowsOf = (sql: string, id: string) => db.query<Row, [string]>(sql).all(id);

const shapeOf = (row: Row, values: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(row).map(([key, value]) => {
      const known = Object.entries(values).find(([, candidate]) => candidate === value);
      if (known) return [key, known[0]];
      if (/^(id|token|slug)$/.test(key)) return [key, `${typeof value}:${key === "slug" ? "" : String(value).length}`];
      if (/At$/.test(key)) return [key, typeof value];
      return [key, value];
    }),
  );

const snapshot = async ({ userId, organizationId, email, cookie }: TestAccount) => {
  const values = { userId, organizationId, email };
  const rows = (sql: string, id: string) => rowsOf(sql, id).map((row) => shapeOf(row, values));
  const me = await call("/v1/me", { cookie });
  const organizations = await call("/v1/organizations", { cookie });
  const lifetime = db
    .query<{ expiresAt: string; createdAt: string }, [string]>(
      "SELECT expiresAt, createdAt FROM session WHERE userId = ?",
    )
    .get(userId);
  return {
    user: rows('SELECT * FROM "user" WHERE id = ?', userId),
    sessions: rows("SELECT * FROM session WHERE userId = ?", userId),
    members: rows("SELECT * FROM member WHERE userId = ?", userId),
    organizations: rows("SELECT * FROM organization WHERE id = ?", organizationId),
    lifetimeInMinutes: Math.round(
      (Date.parse(lifetime?.expiresAt ?? "") - Date.parse(lifetime?.createdAt ?? "")) / 60_000,
    ),
    cookieNames: cookie.split("; ").map((part) => part.split("=")[0]),
    meStatus: me.status,
    me: Object.keys((await body<Row>(me)).data),
    organizationsStatus: organizations.status,
    listed: (await body<Row[]>(organizations)).data.map((row) => shapeOf(row, values)),
  };
};

const credentialsOf = ({ userId }: TestAccount) => rowsOf("SELECT * FROM account WHERE userId = ?", userId);

beforeEach(resetDatabase);

test("matches a signed up account in everything but the password credential", async () => {
  await signUp("First");
  const signed = await signUp("Same Name");
  const fixture = await createAccount("Same Name");
  const expected = await snapshot(signed);
  expect(await snapshot(fixture)).toEqual(expected);
  expect(expected).toMatchObject({ meStatus: 200, organizationsStatus: 200, user: [{ emailVerified: 0 }] });
  expect(credentialsOf(signed)).toHaveLength(1);
  expect(credentialsOf(fixture)).toHaveLength(0);
});

test("the first account after a reset goes through the real sign up", async () => {
  expect(credentialsOf(await createAccount("First"))).toHaveLength(1);
  expect(credentialsOf(await createAccount("Second"))).toHaveLength(0);
});

test("keeps cookies signed and organizations isolated", async () => {
  await signUp("First");
  const [one, two] = [await createAccount("One"), await createAccount("Two")];
  expect(one.organizationId).not.toBe(two.organizationId);
  expect((await createApiKey(one)).key).toBeString();
  expect((await call("/v1/me", { cookie: `${one.cookie.slice(0, -12)}AAAAAAAAAAA%3D` })).status).toBe(401);
});

test("runs the production hooks when sign up is closed", async () => {
  await signUp("First");
  const { ALLOW_SIGNUP } = env;
  env.ALLOW_SIGNUP = false;
  try {
    await expect(createAccount("Refused")).rejects.toThrow();
  } finally {
    env.ALLOW_SIGNUP = ALLOW_SIGNUP;
  }
});
