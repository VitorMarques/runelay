import { beforeAll, describe, expect, test } from "bun:test";
import type { MemoryFolderView } from "@runelay/shared";
import { db } from "@/db/connection";
import {
  FOLDER_ACCESS_OWN_ROLE_MESSAGE,
  FOLDER_ACCESS_ROLES_MESSAGE,
  FOLDER_ACCESS_ROOT_MESSAGE,
  folderTakenMessage,
} from "@/modules/memory-folders/constants/memory-folder.constants";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { createRole, joinTeam } from "../../../../test/team-helpers";

const PATH = "/v1/memory-folders/restricted";

let owner: TestAccount;
let member: TestAccount;

const send = async <T>(account: TestAccount, path: string, method = "GET", json?: unknown) => {
  const response = await call(path, { method, cookie: account.cookie, json });
  return { status: response.status, ...(await body<T>(response)) };
};

const createRestricted = (account: TestAccount, name: string, fields: Record<string, unknown> = {}) =>
  send<MemoryFolderView>(account, PATH, "POST", { name, color: "red", roleIds: [], ...fields });

const stored = (name: string) =>
  db
    .query<{ role_ids: string | null }, string[]>(
      "SELECT role_ids FROM memory_folders WHERE organization_id = ? AND name = ?",
    )
    .all(owner.organizationId, name);

const namesSeenBy = async (account: TestAccount) =>
  (await send<MemoryFolderView[]>(account, "/v1/memory-folders")).data.map(({ name }) => name);

beforeAll(async () => {
  owner = await signUp("Restricted Owner");
  member = await joinTeam(owner, "Restricted Member");
});

describe("creating a restricted folder", () => {
  test("the first write already carries the roles", async () => {
    db.run(`CREATE TEMP TABLE first_write AS SELECT name, role_ids FROM memory_folders WHERE 0`);
    db.run(`CREATE TEMP TRIGGER record_first_write AFTER INSERT ON main.memory_folders
      BEGIN INSERT INTO first_write VALUES (NEW.name, NEW.role_ids); END`);
    try {
      const created = await createRestricted(owner, "Sealed", { roleIds: ["viewer", "viewer"] });
      expect(created.status).toBe(201);
      expect(created.data).toMatchObject({ name: "Sealed", parentId: null, roleIds: ["viewer"] });
      expect(db.query("SELECT * FROM first_write").all()).toEqual([{ name: "Sealed", role_ids: '["viewer"]' }]);
    } finally {
      db.run("DROP TRIGGER record_first_write");
      db.run("DROP TABLE first_write");
    }
    expect(await namesSeenBy(member)).not.toContain("Sealed");
    expect(await namesSeenBy(owner)).toContain("Sealed");
  });

  test("an empty list closes the folder to everyone but owner and admin", async () => {
    expect((await createRestricted(owner, "Empty List")).data.roleIds).toEqual([]);
    expect(stored("Empty List")).toEqual([{ role_ids: "[]" }]);
    expect(await namesSeenBy(member)).not.toContain("Empty List");
  });

  test("a refused request leaves no folder behind", async () => {
    const root = await send<MemoryFolderView>(owner, "/v1/memory-folders", "POST", { name: "Base", color: "red" });
    const refusals = [
      [await createRestricted(owner, "Refused", { roleIds: ["ghost"] }), FOLDER_ACCESS_ROLES_MESSAGE],
      [await createRestricted(owner, "Refused", { roleIds: ["admin"] }), FOLDER_ACCESS_ROLES_MESSAGE],
      [await createRestricted(owner, "Refused", { parentId: root.data.id }), FOLDER_ACCESS_ROOT_MESSAGE],
    ] as const;
    for (const [{ status, error }, message] of refusals) {
      expect(status).toBe(400);
      expect(error?.message).toBe(message);
    }
    for (const roleIds of [null, undefined, "member"])
      expect((await createRestricted(owner, "Refused", { roleIds })).status).toBe(400);
    expect(stored("Refused")).toEqual([]);
    expect((await createRestricted(owner, "base")).error?.message).toBe(folderTakenMessage("base"));
    expect(stored("Base")).toEqual([{ role_ids: null }]);
  });

  test("a failed write leaves no folder behind", async () => {
    db.run(`CREATE TEMP TRIGGER refuse_restricted BEFORE INSERT ON main.memory_folders
      BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END`);
    try {
      expect((await createRestricted(owner, "Broken")).status).toBe(500);
    } finally {
      db.run("DROP TRIGGER refuse_restricted");
    }
    expect(stored("Broken")).toEqual([]);
  });

  test("it needs the panel, folders.manage and roles.manage", async () => {
    const { key } = await createApiKey(owner, "restricted");
    const json = { name: "Forbidden", color: "red", roleIds: [] };
    expect((await call(PATH, { method: "POST", bearer: key, json })).status).toBe(403);
    expect((await call(PATH, { method: "POST", json })).status).toBe(401);
    for (const permission of ["folders.manage", "roles.manage"] as const) {
      const { data: role } = await createRole(owner, `Only ${permission}`, [permission]);
      const account = await joinTeam(owner, `Restricted ${permission}`, role.id);
      expect((await createRestricted(account, "Forbidden", { roleIds: [role.id] })).status).toBe(403);
    }
    expect(stored("Forbidden")).toEqual([]);
  });

  test("a role manager has to keep their own role", async () => {
    const { data: role } = await createRole(owner, "Folder Lead", ["folders.manage", "roles.manage"]);
    const lead = await joinTeam(owner, "Restricted Lead", role.id);
    for (const roleIds of [[], ["member"]])
      expect((await createRestricted(lead, "Own", { roleIds })).error?.message).toBe(FOLDER_ACCESS_OWN_ROLE_MESSAGE);
    expect(stored("Own")).toEqual([]);
    expect((await createRestricted(lead, "Own", { roleIds: [role.id] })).data.roleIds).toEqual([role.id]);
  });
});

test("the default creation stays open and ignores roles", async () => {
  const created = await send<MemoryFolderView>(owner, "/v1/memory-folders", "POST", {
    name: "Default",
    color: "red",
    roleIds: [],
  });
  expect(created.data.roleIds).toBeNull();
  expect(await namesSeenBy(member)).toContain("Default");
});
