import { beforeAll, describe, expect, test } from "bun:test";
import {
  BUILT_IN_ROLE_PERMISSIONS,
  type InvitationPreviewView,
  type MemberView,
  type MeView,
  type RoleView,
  TEAM_PERMISSIONS,
} from "@runelay/shared";
import { db } from "@/db/connection";
import {
  BUILT_IN_ROLE_LOCKED_MESSAGE,
  MEMBER_INVITE_FORBIDDEN_MESSAGE,
  ROLE_ESCALATION_MESSAGE,
  ROLE_MANAGE_FORBIDDEN_MESSAGE,
  ROLE_NAME_TAKEN_MESSAGE,
} from "@/modules/organizations/constants/role.constants";
import { TEAM_MANAGE_FORBIDDEN_MESSAGE } from "@/modules/organizations/constants/team.constants";
import { accessOf, permissionsOf } from "@/modules/organizations/services/permission.service";
import { assignableRole } from "@/modules/organizations/services/role.service";
import { withQueryFaultAsync } from "../../../../test/db-fault-helpers";
import { body, call, signUp, type TestAccount } from "../../../../test/helpers";
import {
  accept,
  changeRole,
  createRole,
  invite,
  invitesOf,
  joinTeam,
  memberIdOf,
  tokenOf,
} from "../../../../test/team-helpers";

let owner: TestAccount;
let admin: TestAccount;
let member: TestAccount;

const roles = async (account: TestAccount) =>
  (await body<RoleView[]>(await call("/v1/organizations/roles", { cookie: account.cookie }))).data;

const patchRole = (account: TestAccount, id: string, json: Record<string, unknown>) =>
  call(`/v1/organizations/roles/${id}`, { method: "PATCH", cookie: account.cookie, json });

const postRole = (name: string) =>
  call("/v1/organizations/roles", { method: "POST", cookie: owner.cookie, json: { name, permissions: [] } });

const deleteRole = (account: TestAccount, id: string) =>
  call(`/v1/organizations/roles/${id}`, { method: "DELETE", cookie: account.cookie });

const me = async (account: TestAccount) => (await body<MeView>(await call("/v1/me", { cookie: account.cookie }))).data;

const roleOf = async (account: TestAccount) =>
  (await body<MemberView[]>(await call("/v1/organizations/members?status=member", { cookie: owner.cookie }))).data.find(
    (row) => row.userId === account.userId,
  );

const withRole = async (name: string, permissions: (typeof TEAM_PERMISSIONS)[number][]) => {
  const { data: role } = await createRole(owner, name, permissions);
  const account = await joinTeam(owner, `${name} User`);
  expect((await changeRole(owner, await memberIdOf(owner, account), role.id)).status).toBe(200);
  return { role, account };
};

beforeAll(async () => {
  owner = await signUp("Roles Owner");
  admin = await joinTeam(owner, "Roles Admin", "admin");
  member = await joinTeam(owner, "Roles Member");
});

describe("listing roles", () => {
  test("built-ins come first with their permissions and member counts", async () => {
    const list = await roles(member);
    expect(list.slice(0, 4)).toEqual([
      {
        id: "owner",
        name: "Dono",
        builtIn: true,
        isDefault: false,
        icon: "crown",
        color: "yellow",
        permissions: [...TEAM_PERMISSIONS],
        memberCount: 1,
      },
      {
        id: "admin",
        name: "Admin",
        builtIn: true,
        isDefault: false,
        icon: "shield",
        color: "purple",
        permissions: [...BUILT_IN_ROLE_PERMISSIONS.admin],
        memberCount: 1,
      },
      {
        id: "member",
        name: "Membro",
        builtIn: true,
        isDefault: true,
        icon: "user",
        color: "gray",
        permissions: [...BUILT_IN_ROLE_PERMISSIONS.member],
        memberCount: expect.any(Number),
      },
      {
        id: "viewer",
        name: "Só leitura",
        builtIn: true,
        isDefault: false,
        icon: "eye",
        color: "teal",
        permissions: [],
        memberCount: 0,
      },
    ]);
  });

  test("me carries the resolved permissions of the active organization", async () => {
    expect((await me(owner)).organization.permissions).toEqual([...TEAM_PERMISSIONS]);
    expect((await me(member)).organization.permissions).toEqual([...BUILT_IN_ROLE_PERMISSIONS.member]);
  });
});

describe("creating roles", () => {
  test("an admin creates a custom role with deduplicated permissions in catalog order", async () => {
    const { response, data } = await createRole(admin, "Editor", ["skills.write", "memories.write", "skills.write"]);
    expect(response.status).toBe(201);
    expect(data).toEqual({
      id: expect.stringMatching(/^role_[0-9a-f]{32}$/),
      name: "Editor",
      builtIn: false,
      isDefault: false,
      icon: "shield",
      color: "blue",
      permissions: ["memories.write", "skills.write"],
      memberCount: 0,
    });
    expect((await roles(member)).at(-1)?.id).toBe(data.id);
  });

  test("a custom role keeps the icon and color it was created with", async () => {
    const created = await call("/v1/organizations/roles", {
      method: "POST",
      cookie: owner.cookie,
      json: { name: "Designer", permissions: [], icon: "palette", color: "pink" },
    });
    expect(created.status).toBe(201);
    const { data } = await body<RoleView>(created);
    expect(data).toMatchObject({ icon: "palette", color: "pink" });
    expect((await roles(member)).find((item) => item.id === data.id)).toMatchObject({ icon: "palette", color: "pink" });
    for (const json of [
      { name: "Bad Icon", permissions: [], icon: "dragon" },
      { name: "Bad Color", permissions: [], color: "magenta" },
    ]) {
      const refused = await call("/v1/organizations/roles", { method: "POST", cookie: owner.cookie, json });
      expect(refused.status).toBe(400);
    }
  });

  test("names are unique per team, ignoring case and the built-in names", async () => {
    await createRole(owner, "Revisor", []);
    for (const name of ["revisor", "admin", "MEMBRO", "só LEITURA"]) {
      const { response, error } = await createRole(owner, name, []);
      expect(response.status).toBe(409);
      expect(error).toMatchObject({ code: "ALREADY_EXISTS", message: ROLE_NAME_TAKEN_MESSAGE });
    }
    const other = await signUp("Other Team");
    expect((await createRole(other, "Revisor", [])).response.status).toBe(201);
  });

  test("needs roles.manage and valid input", async () => {
    const refused = await createRole(member, "Nope", []);
    expect(refused.response.status).toBe(403);
    expect(refused.error?.message).toBe(ROLE_MANAGE_FORBIDDEN_MESSAGE);
    expect((await createRole(owner, "", [])).response.status).toBe(400);
    expect((await createRole(owner, "x".repeat(41), [])).response.status).toBe(400);
    const unknown = await call("/v1/organizations/roles", {
      method: "POST",
      cookie: owner.cookie,
      json: { name: "Bad", permissions: ["everything"] },
    });
    expect(unknown.status).toBe(400);
  });

  test("a role manager cannot create a role stronger than their own", async () => {
    const { account } = await withRole("Role Manager", ["roles.manage", "memories.write"]);
    const stronger = await createRole(account, "Stronger", ["memories.write", "members.manage"]);
    expect(stronger.response.status).toBe(403);
    expect(stronger.error?.message).toBe(ROLE_ESCALATION_MESSAGE);
    const within = await createRole(account, "Within", ["memories.write"]);
    expect(within.response.status).toBe(201);
  });

  test("an admin cannot hand out the agent governance permissions", async () => {
    const agent = await createRole(admin, "Agent Governor", ["policies.agent"]);
    expect(agent.response.status).toBe(403);
    expect(agent.error?.message).toBe(ROLE_ESCALATION_MESSAGE);
    const byOwner = await createRole(owner, "Agent Governor", ["policies.agent", "approvals.agent"]);
    expect(byOwner.response.status).toBe(201);
  });
});

describe("editing roles", () => {
  test("renames and changes permissions of a custom role", async () => {
    const existing = await createRole(owner, "Publisher", []);
    expect(existing.response.status).toBe(201);
    const { data: role } = await createRole(owner, "Draft", ["memories.write"]);
    const renamed = await patchRole(owner, role.id, { name: "Writer" });
    expect((await body<RoleView>(renamed)).data).toMatchObject({ name: "Writer", permissions: ["memories.write"] });
    const changed = await patchRole(admin, role.id, { permissions: ["skills.write", "connections.create"] });
    expect((await body<RoleView>(changed)).data).toMatchObject({
      name: "Writer",
      permissions: ["connections.create", "skills.write"],
    });
    const taken = await patchRole(owner, role.id, { name: "publisher" });
    expect(taken.status).toBe(409);
    expect((await patchRole(owner, role.id, { name: "WRITER" })).status).toBe(200);
    expect((await patchRole(owner, role.id, {})).status).toBe(400);
  });

  test("changes the icon and color without touching name or permissions", async () => {
    const { data: role } = await createRole(owner, "Painter", ["memories.write"]);
    const recolored = await patchRole(owner, role.id, { icon: "rocket", color: "green" });
    expect((await body<RoleView>(recolored)).data).toMatchObject({
      name: "Painter",
      icon: "rocket",
      color: "green",
      permissions: ["memories.write"],
    });
    const renamed = await patchRole(owner, role.id, { name: "Painter Pro" });
    expect((await body<RoleView>(renamed)).data).toMatchObject({ name: "Painter Pro", icon: "rocket", color: "green" });
    expect((await patchRole(owner, role.id, { color: "magenta" })).status).toBe(400);
  });

  test("built-ins are locked and unknown roles are not found", async () => {
    for (const id of ["owner", "admin", "member", "viewer"]) {
      const response = await patchRole(owner, id, { name: "Changed" });
      expect(response.status).toBe(403);
      expect((await body(response)).error?.message).toBe(BUILT_IN_ROLE_LOCKED_MESSAGE);
      expect((await body(await deleteRole(owner, id))).error?.message).toBe(BUILT_IN_ROLE_LOCKED_MESSAGE);
    }
    const missing = await patchRole(owner, "role_missing", { name: "Ghost" });
    expect(missing.status).toBe(404);
    expect((await body(missing)).error?.code).toBe("ROLE_NOT_FOUND");
    expect((await deleteRole(owner, "role_missing")).status).toBe(404);
  });

  test("a role that already had the name of a built-in stays editable", async () => {
    const { data: role } = await createRole(owner, "Old Name", []);
    db.query("UPDATE organization_roles SET name = 'Só leitura' WHERE id = ?").run(role.id);
    const changed = await patchRole(owner, role.id, { name: "Só leitura", permissions: ["memories.write"] });
    expect(changed.status).toBe(200);
    expect((await body<RoleView>(changed)).data.permissions).toEqual(["memories.write"]);
    expect((await deleteRole(owner, role.id)).status).toBe(200);
  });

  test("a role manager cannot grow their own role nor touch a stronger one", async () => {
    const { role, account } = await withRole("Self Grower", ["roles.manage", "skills.write"]);
    const grow = await patchRole(account, role.id, { permissions: ["roles.manage", "skills.write", "apiKeys.manage"] });
    expect(grow.status).toBe(403);
    expect((await body(grow)).error?.message).toBe(ROLE_ESCALATION_MESSAGE);
    const { data: strong } = await createRole(owner, "Strong", ["members.manage"]);
    expect((await patchRole(account, strong.id, { name: "Weak" })).status).toBe(403);
    expect((await deleteRole(account, strong.id)).status).toBe(403);
    expect((await patchRole(account, role.id, { name: "Self Shrinker", permissions: ["roles.manage"] })).status).toBe(
      200,
    );
    expect((await patchRole(member, role.id, { name: "Member Try" })).status).toBe(403);
  });
});

describe("deleting roles", () => {
  test("members and pending invites of a deleted role fall back to member", async () => {
    const { role, account } = await withRole("Temporary", ["memories.write"]);
    const pending = await invite(owner, role.id);
    expect(pending.data.roleName).toBe("Temporary");
    expect((await roles(owner)).find((item) => item.id === role.id)?.memberCount).toBe(1);
    const response = await deleteRole(owner, role.id);
    expect(response.status).toBe(200);
    expect((await body(response)).data).toEqual({ deleted: true });
    expect(await roleOf(account)).toMatchObject({ role: "member", roleName: "Membro" });
    expect((await roles(owner)).map((item) => item.id)).not.toContain(role.id);
    expect((await invitesOf(owner)).find((item) => item.id === pending.data.id)).toMatchObject({
      role: "member",
      roleName: "Membro",
    });
    expect((await me(account)).organization.permissions).toEqual([...BUILT_IN_ROLE_PERMISSIONS.member]);
  });

  test("a role in use is only deleted by someone who covers the member role", async () => {
    const { account: manager } = await withRole("Role Cleaner", ["roles.manage"]);
    const { role: held, account: holder } = await withRole("Held Empty", []);
    const refused = await deleteRole(manager, held.id);
    expect(refused.status).toBe(403);
    expect((await body(refused)).error?.message).toBe(ROLE_ESCALATION_MESSAGE);
    expect(await roleOf(holder)).toMatchObject({ role: held.id });

    const { data: invited } = await createRole(owner, "Invited Empty", []);
    const { data: pending } = await invite(owner, invited.id);
    expect((await deleteRole(manager, invited.id)).status).toBe(403);
    const revoked = await call(`/v1/organizations/invitations/${pending.id}`, {
      method: "DELETE",
      cookie: owner.cookie,
    });
    expect(revoked.status).toBe(200);
    expect((await deleteRole(manager, invited.id)).status).toBe(200);
    expect((await deleteRole(owner, held.id)).status).toBe(200);
  });

  test("a member pointing at a role that no longer exists acts as member", async () => {
    const orphan = await joinTeam(owner, "Orphan");
    db.query("UPDATE member SET role = 'role_gone' WHERE userId = ? AND organizationId = ?").run(
      orphan.userId,
      owner.organizationId,
    );
    expect(await roleOf(orphan)).toMatchObject({ role: "role_gone", roleName: "Membro" });
    expect((await me(orphan)).organization.permissions).toEqual([...BUILT_IN_ROLE_PERMISSIONS.member]);
  });
});

describe("assigning roles", () => {
  test("invites and member changes accept custom roles and show their name", async () => {
    const { data: role } = await createRole(owner, "Support", ["memories.write", "skills.write"]);
    const { data: invitation } = await invite(owner, role.id);
    expect(invitation).toMatchObject({ role: role.id, roleName: "Support" });
    const preview = await body<InvitationPreviewView>(await call(`/v1/invitations/${tokenOf(invitation.link)}`));
    expect(preview.data).toMatchObject({ role: role.id, roleName: "Support" });
    const guest = await signUp("Support Guest");
    expect((await accept(guest, tokenOf(invitation.link))).status).toBe(200);
    expect(await roleOf(guest)).toMatchObject({ role: role.id, roleName: "Support" });
    expect((await me(guest)).organization).toMatchObject({
      role: role.id,
      permissions: ["memories.write", "skills.write"],
    });
    const changed = await changeRole(admin, await memberIdOf(owner, guest), "member");
    expect((await body<MemberView>(changed)).data).toMatchObject({ role: "member", roleName: "Membro" });
    const back = await changeRole(admin, await memberIdOf(owner, guest), role.id);
    expect((await body<MemberView>(back)).data).toMatchObject({ role: role.id, roleName: "Support" });
  });

  test("viewer is assignable on invites and role changes and has no permissions", async () => {
    const { response, data } = await invite(owner, "viewer");
    expect(response.status).toBe(201);
    expect(data).toMatchObject({ role: "viewer", roleName: "Só leitura" });
    const guest = await signUp("Viewer Guest");
    expect((await accept(guest, tokenOf(data.link))).status).toBe(200);
    expect(await roleOf(guest)).toMatchObject({ role: "viewer", roleName: "Só leitura" });
    expect((await me(guest)).organization).toMatchObject({ role: "viewer", permissions: [] });
    const guestId = await memberIdOf(owner, guest);
    expect((await changeRole(owner, guestId, "member")).status).toBe(200);
    expect((await changeRole(owner, guestId, "viewer")).status).toBe(200);
    expect(await roleOf(guest)).toMatchObject({ role: "viewer" });
  });

  test("an unknown role id is refused with a clear error", async () => {
    const changed = await changeRole(owner, await memberIdOf(owner, member), "role_unknown");
    expect(changed.status).toBe(404);
    expect((await body(changed)).error).toMatchObject({
      code: "ROLE_NOT_FOUND",
      message: "Cargo não encontrado neste time.",
    });
    expect((await invite(owner, "role_unknown")).error?.code).toBe("ROLE_NOT_FOUND");
    expect((await invite(owner, "owner")).response.status).toBe(400);
  });

  test("a manager assigns only roles within their own permissions", async () => {
    const { role: weak } = await withRole("Weak Role", ["memories.write"]);
    const { account: manager } = await withRole("Manager", [
      "members.manage",
      "members.invite",
      ...BUILT_IN_ROLE_PERMISSIONS.member,
    ]);
    const target = await joinTeam(owner, "Managed");
    const targetId = await memberIdOf(owner, target);
    expect((await changeRole(manager, targetId, weak.id)).status).toBe(200);
    const promote = await changeRole(manager, targetId, "admin");
    expect(promote.status).toBe(403);
    expect((await body(promote)).error?.message).toBe(ROLE_ESCALATION_MESSAGE);
    expect((await changeRole(manager, targetId, "member")).status).toBe(200);
    const invitation = await invite(manager, "admin");
    expect(invitation.response.status).toBe(403);
    expect(invitation.error?.message).toBe(ROLE_ESCALATION_MESSAGE);
    expect((await invite(manager, weak.id)).response.status).toBe(201);
  });

  test("a manager cannot change or remove someone stronger", async () => {
    const { account: manager } = await withRole("Junior Manager", ["members.manage"]);
    const adminId = await memberIdOf(owner, admin);
    const demote = await changeRole(manager, adminId, "member");
    expect(demote.status).toBe(403);
    expect((await body(demote)).error?.message).toBe(ROLE_ESCALATION_MESSAGE);
    const removal = await call(`/v1/organizations/members/${adminId}`, { method: "DELETE", cookie: manager.cookie });
    expect(removal.status).toBe(403);
    expect(await roleOf(admin)).toMatchObject({ role: "admin" });
  });

  test("inviting needs members.invite and changing roles needs members.manage", async () => {
    const { account: inviter } = await withRole("Inviter", ["members.invite", ...BUILT_IN_ROLE_PERMISSIONS.member]);
    const created = await invite(inviter, "member");
    expect(created.response.status).toBe(201);
    const revoked = await call(`/v1/organizations/invitations/${created.data.id}`, {
      method: "DELETE",
      cookie: inviter.cookie,
    });
    expect(revoked.status).toBe(200);
    const change = await changeRole(inviter, await memberIdOf(owner, member), "member");
    expect((await body(change)).error?.message).toBe(TEAM_MANAGE_FORBIDDEN_MESSAGE);
    const refused = await invite(member, "member");
    expect(refused.error?.message).toBe(MEMBER_INVITE_FORBIDDEN_MESSAGE);
  });
});

describe("permission resolution", () => {
  test("an ownerless api key and a stranger get no permissions", () => {
    expect(permissionsOf(owner.organizationId, null).data).toEqual([]);
    expect(accessOf(owner.organizationId, "stranger").data).toEqual({ role: null, permissions: [] });
  });

  test("the owner role is never assignable", () => {
    const assigned = assignableRole(owner.organizationId, owner.userId, "owner", "members.manage", "nope");
    expect(assigned.error?.message).toBe(BUILT_IN_ROLE_LOCKED_MESSAGE);
  });
});

describe("storage failures", () => {
  test("role reads and writes surface as STORAGE_FAILED", async () => {
    const { data: role } = await createRole(owner, "Faulty", []);
    const findRole = (sql: string) => sql.includes("FROM organization_roles WHERE organization_id = ? AND id = ?");
    const cases: [(sql: string) => boolean, () => Response | Promise<Response>][] = [
      [(sql) => sql.includes("GROUP BY role"), () => call("/v1/organizations/roles", { cookie: owner.cookie })],
      [
        (sql) => sql.includes("ORDER BY created_at, name"),
        () => call("/v1/organizations/roles", { cookie: owner.cookie }),
      ],
      [(sql) => sql.startsWith("SELECT id FROM organization_roles"), () => postRole("X")],
      [(sql) => sql.startsWith("INSERT INTO organization_roles"), () => postRole("Y")],
      [(sql) => sql.startsWith("UPDATE organization_roles"), () => patchRole(owner, role.id, { name: "Z" })],
      [findRole, () => patchRole(owner, role.id, { name: "W" })],
      [findRole, async () => changeRole(owner, await memberIdOf(owner, member), role.id)],
      [(sql) => sql.startsWith("SELECT EXISTS (SELECT 1 FROM member"), () => deleteRole(owner, role.id)],
      [(sql) => sql.startsWith("DELETE FROM organization_roles"), () => deleteRole(owner, role.id)],
      [(sql) => sql.includes("SELECT m.role, r.permissions"), () => call("/v1/me", { cookie: owner.cookie })],
    ];
    for (const [matches, run] of cases) {
      const response = await withQueryFaultAsync(matches, run);
      expect((await body(response)).error?.code).toBe("STORAGE_FAILED");
    }
  });
});
