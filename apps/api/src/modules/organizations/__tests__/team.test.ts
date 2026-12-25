import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import {
  INVITE_PATH,
  INVITE_TOKEN_HEADER,
  type InvitationPreviewView,
  type MemberView,
  type MeView,
  ORGANIZATION_HEADER,
} from "@runelay/shared";
import { env } from "@/config/env";
import { db } from "@/db/connection";
import { ensurePersonalOrganization } from "@/modules/auth/repositories/membership.repository";
import { INVITATION_EMAIL_MISMATCH_MESSAGE } from "@/modules/organizations/constants/team.constants";
import { signIn, signUpRequest, uniqueEmail } from "../../../../test/auth-helpers";
import { withQueryFaultAsync } from "../../../../test/db-fault-helpers";
import { body, call, createApiKey, resetDatabase, signUp, type TestAccount } from "../../../../test/helpers";
import { withEnv } from "../../../../test/sources-helpers";
import {
  accept,
  changeRole,
  cookieOf,
  invite,
  invitesOf,
  joinTeam,
  teamOf,
  tokenOf,
} from "../../../../test/team-helpers";

let owner: TestAccount;
let admin: TestAccount;
let member: TestAccount;
const restores: (() => void)[] = [];

const members = async (account: TestAccount) =>
  (await body<MemberView[]>(await call("/v1/organizations/members?status=member", { cookie: account.cookie }))).data;

const memberIdOf = async (account: TestAccount) =>
  (await members(owner)).find((row) => row.userId === account.userId)?.id ?? "";

const removeMember = (actor: TestAccount, memberId: string) =>
  call(`/v1/organizations/members/${memberId}`, { method: "DELETE", cookie: actor.cookie });

const activeOrganization = async (account: TestAccount) =>
  (await body<MeView>(await call("/v1/me", { cookie: account.cookie }))).data.organization.id;

beforeAll(async () => {
  resetDatabase();
  owner = await signUp("Team Owner");
  admin = await joinTeam(owner, "Team Admin", "admin");
  member = await joinTeam(owner, "Team Member");
});

afterEach(() => {
  for (const restore of restores.splice(0).reverse()) restore();
});

describe("members", () => {
  test("lists the team with the owner first", async () => {
    const rows = await members(member);
    expect(rows.map((row) => row.role)).toEqual(["owner", "admin", "member"]);
    expect(rows[0]).toMatchObject({ userId: owner.userId, email: owner.email, name: "Team Owner" });
    expect(rows.map((row) => row.userId)).toEqual([owner.userId, admin.userId, member.userId]);
  });

  test("a member cannot change roles or remove someone else", async () => {
    const adminId = await memberIdOf(admin);
    const promote = await changeRole(member, adminId, "member");
    expect(promote.status).toBe(403);
    expect((await body(promote)).error?.code).toBe("FORBIDDEN");
    const kick = await removeMember(member, adminId);
    expect(kick.status).toBe(403);
    expect((await members(owner)).map((row) => row.userId)).toContain(admin.userId);
  });

  test("the owner cannot be changed or removed, not even by the owner", async () => {
    const ownerId = await memberIdOf(owner);
    for (const actor of [admin, owner]) {
      const demote = await changeRole(actor, ownerId, "member");
      expect(demote.status).toBe(403);
      expect((await body(demote)).error?.code).toBe("OWNER_LOCKED");
      const removal = await removeMember(actor, ownerId);
      expect((await body(removal)).error?.code).toBe("OWNER_LOCKED");
    }
    expect((await members(owner))[0]).toMatchObject({ userId: owner.userId, role: "owner" });
  });

  test("an admin changes the role of a member", async () => {
    const memberId = await memberIdOf(member);
    const promoted = await changeRole(admin, memberId, "admin");
    expect(promoted.status).toBe(200);
    expect((await body<MemberView>(promoted)).data).toMatchObject({
      id: memberId,
      userId: member.userId,
      role: "admin",
    });
    expect((await members(owner)).find((row) => row.id === memberId)?.role).toBe("admin");
    const demoted = await changeRole(owner, memberId, "member");
    expect((await body<MemberView>(demoted)).data.role).toBe("member");
  });

  test("refuses the owner role and unknown members", async () => {
    const invalid = await changeRole(owner, await memberIdOf(member), "owner");
    expect(invalid.status).toBe(400);
    const missing = await changeRole(owner, "missing", "admin");
    expect(missing.status).toBe(404);
    expect((await body(missing)).error?.code).toBe("MEMBER_NOT_FOUND");
    expect((await body(await removeMember(owner, "missing"))).error?.code).toBe("MEMBER_NOT_FOUND");
  });

  test("team routes need a session, not an api key", async () => {
    const key = await createApiKey(owner, "team");
    expect((await call("/v1/organizations/members", { bearer: key.key })).status).toBe(401);
    const posted = await call("/v1/organizations/invitations", { method: "POST", bearer: key.key, json: {} });
    expect(posted.status).toBe(401);
  });

  test("a member leaves the team and loses the keys created there", async () => {
    const leaver = await joinTeam(owner, "Leaver");
    const key = await createApiKey(leaver, "leaver");
    const shared = await createApiKey(owner, "stays");
    expect((await call("/v1/sources", { bearer: key.key })).status).toBe(200);
    const left = await removeMember(leaver, await memberIdOf(leaver));
    expect(left.status).toBe(200);
    expect((await body(left)).data).toEqual({ removed: true });
    expect((await members(owner)).map((row) => row.userId)).not.toContain(leaver.userId);
    expect(await activeOrganization(leaver)).toBe(
      db.query<{ id: string }, [string]>("SELECT organizationId AS id FROM member WHERE userId = ?").get(leaver.userId)
        ?.id ?? "",
    );
    expect(await activeOrganization(leaver)).not.toBe(owner.organizationId);
    expect((await call("/v1/sources", { bearer: key.key })).status).toBe(401);
    expect((await call("/v1/sources", { bearer: shared.key })).status).toBe(200);
    const owners = db.query<{ total: number }, [string]>(
      "SELECT COUNT(*) AS total FROM api_key_owners WHERE user_id = ?",
    );
    expect(owners.get(leaver.userId)?.total).toBe(0);
  });

  test("an admin removes a member", async () => {
    const removed = await joinTeam(owner, "Removed");
    const response = await removeMember(admin, await memberIdOf(removed));
    expect(response.status).toBe(200);
    expect((await members(owner)).map((row) => row.userId)).not.toContain(removed.userId);
    expect((await call("/v1/organizations/members", { cookie: removed.cookie })).status).toBe(200);
    expect(await activeOrganization(removed)).not.toBe(owner.organizationId);
  });

  test("storage failures surface as STORAGE_FAILED", async () => {
    const target = await joinTeam(owner, "Fault");
    const targetId = await memberIdOf(target);
    const steps = [
      (sql: string) => sql.startsWith("UPDATE member SET role"),
      (sql: string) => sql.includes("FROM member m JOIN"),
    ];
    for (const matches of steps) {
      const response = await withQueryFaultAsync(matches, () => changeRole(owner, targetId, "admin"));
      expect((await body(response)).error?.code).toBe("STORAGE_FAILED");
    }
    for (const matches of [
      (sql: string) => sql.startsWith("DELETE FROM member"),
      (sql: string) => sql.startsWith("UPDATE session SET activeOrganizationId"),
    ]) {
      const response = await withQueryFaultAsync(matches, () => removeMember(owner, targetId));
      expect((await body(response)).error?.code).toBe("STORAGE_FAILED");
    }
    expect((await members(owner)).map((row) => row.userId)).not.toContain(target.userId);
    const listed = await withQueryFaultAsync(
      (sql) => sql.includes("FROM member m JOIN"),
      () => call("/v1/organizations/members", { cookie: owner.cookie }),
    );
    expect((await body(listed)).error?.code).toBe("STORAGE_FAILED");
  });
});

describe("invitations", () => {
  test("the owner creates a link that anyone can preview", async () => {
    const { response, data } = await invite(owner);
    expect(response.status).toBe(201);
    expect(data.role).toBe("member");
    expect(data.link.startsWith(`${env.PUBLIC_URL}${INVITE_PATH}?token=`)).toBe(true);
    expect(new Date(data.expiresAt).getTime()).toBeGreaterThan(Date.now() + 6 * 24 * 60 * 60 * 1000);
    const preview = await call(`/v1/invitations/${tokenOf(data.link)}`);
    expect(preview.status).toBe(200);
    expect((await body<InvitationPreviewView>(preview)).data).toEqual({
      organizationName: expect.any(String),
      organizationLogo: null,
      email: null,
      role: "member",
      roleName: "Membro",
      expiresAt: data.expiresAt,
    });
  });

  test("lists active invitations after the members, without exposing the link", async () => {
    const { data } = await invite(admin, "admin", "  Ana Designer  ");
    expect(data.label).toBe("Ana Designer");
    const listed = await invitesOf(owner);
    expect(listed.find((row) => row.id === data.id)).toEqual({
      kind: "invite",
      id: data.id,
      label: "Ana Designer",
      email: null,
      role: "admin",
      roleName: "Admin",
      link: "",
      expiresAt: data.expiresAt,
      createdAt: data.createdAt,
    });
    expect(listed.every((row) => row.link === "")).toBe(true);
    const everyone = await teamOf(owner);
    const firstInvite = everyone.findIndex((entry) => entry.kind === "invite");
    expect(everyone.slice(0, firstInvite).every((entry) => entry.kind === "member")).toBe(true);
    expect(everyone.slice(firstInvite).every((entry) => entry.kind === "invite")).toBe(true);
    expect((await invite(owner, "member", "")).data.label).toBeNull();
    expect((await invite(owner, "member", "x".repeat(121))).response.status).toBe(400);
  });

  test("only viewers who can invite see the pending invitations", async () => {
    await invite(owner, "member", "Hidden Guest");
    expect(await invitesOf(member)).toEqual([]);
    expect((await teamOf(member)).every((entry) => entry.kind === "member")).toBe(true);
    expect((await invitesOf(admin)).some((row) => row.label === "Hidden Guest")).toBe(true);
  });

  test("searches members by name or email and invites by label, ignoring case and accents", async () => {
    await invite(owner, "member", "Joao Revisor");
    const byLabel = await teamOf(owner, `?query=${encodeURIComponent("JOÃO rev")}`);
    expect(byLabel.map((entry) => entry.kind === "invite" && entry.label)).toEqual(["Joao Revisor"]);
    const byName = await teamOf(owner, "?query=team%20ádmin");
    expect(byName.map((entry) => entry.kind === "member" && entry.userId)).toEqual([admin.userId]);
    const byEmail = await teamOf(owner, `?query=${encodeURIComponent(member.email.toUpperCase())}`);
    expect(byEmail.map((entry) => entry.kind === "member" && entry.userId)).toEqual([member.userId]);
    expect(await teamOf(owner, "?query=nobody-matches-this")).toEqual([]);
    const onlyMembers = await teamOf(owner, "?status=member&query=revisor");
    expect(onlyMembers).toEqual([]);
    expect((await call("/v1/organizations/members?status=everyone", { cookie: owner.cookie })).status).toBe(400);
  });

  test("only owners and admins create or revoke invitations", async () => {
    const created = await invite(member);
    expect(created.response.status).toBe(403);
    expect(created.error?.code).toBe("FORBIDDEN");
    const { data } = await invite(owner);
    const revoke = await call(`/v1/organizations/invitations/${data.id}`, { method: "DELETE", cookie: member.cookie });
    expect(revoke.status).toBe(403);
    expect((await call(`/v1/invitations/${tokenOf(data.link)}`)).status).toBe(200);
  });

  test("a revoked invitation stops working", async () => {
    const { data } = await invite(owner);
    const revoked = await call(`/v1/organizations/invitations/${data.id}`, { method: "DELETE", cookie: admin.cookie });
    expect(revoked.status).toBe(200);
    expect((await body(revoked)).data).toEqual({ revoked: true });
    expect((await invitesOf(owner)).map((row) => row.id)).not.toContain(data.id);
    const preview = await call(`/v1/invitations/${tokenOf(data.link)}`);
    expect(preview.status).toBe(404);
    expect((await body(preview)).error?.code).toBe("INVITATION_NOT_FOUND");
    const guest = await signUp("Late");
    expect((await body(await accept(guest, tokenOf(data.link)))).error?.code).toBe("INVITATION_NOT_FOUND");
    const again = await call(`/v1/organizations/invitations/${data.id}`, { method: "DELETE", cookie: owner.cookie });
    expect(again.status).toBe(404);
  });

  test("an expired invitation cannot be previewed nor accepted", async () => {
    const { data } = await invite(owner);
    db.query("UPDATE organization_invites SET expires_at = ? WHERE id = ?").run(
      new Date(Date.now() - 1000).toISOString(),
      data.id,
    );
    const preview = await call(`/v1/invitations/${tokenOf(data.link)}`);
    expect(preview.status).toBe(410);
    expect((await body(preview)).error?.code).toBe("INVITATION_EXPIRED");
    const guest = await signUp("Expired");
    const accepted = await accept(guest, tokenOf(data.link));
    expect(accepted.status).toBe(410);
    expect(await activeOrganization(guest)).not.toBe(owner.organizationId);
    expect((await invitesOf(owner)).map((row) => row.id)).not.toContain(data.id);
  });

  test("an unknown token is not found", async () => {
    const preview = await call("/v1/invitations/unknown-token");
    expect(preview.status).toBe(404);
    expect((await body(preview)).error?.code).toBe("INVITATION_NOT_FOUND");
  });

  test("accepting needs an account and the link works only once", async () => {
    const { data } = await invite(owner, "admin");
    const token = tokenOf(data.link);
    expect((await call(`/v1/invitations/${token}/accept`, { method: "POST" })).status).toBe(401);
    const guest = await signUp("Twice");
    const first = await accept(guest, token);
    expect(first.status).toBe(200);
    expect((await body<MeView>(first)).data.organization.id).toBe(owner.organizationId);
    const second = await accept(guest, token);
    expect((await body(second)).error?.code).toBe("INVITATION_NOT_FOUND");
    const stranger = await signUp("Second Guest");
    expect((await body(await accept(stranger, token))).error?.code).toBe("INVITATION_NOT_FOUND");
    expect((await members(owner)).map((row) => row.userId)).not.toContain(stranger.userId);
    const rows = (await members(owner)).filter((row) => row.userId === guest.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.role).toBe("admin");
    expect((await invitesOf(owner)).map((row) => row.id)).not.toContain(data.id);
  });

  test("a member accepting their own team's link keeps their role and the link", async () => {
    const { data } = await invite(owner);
    const self = await accept(owner, tokenOf(data.link));
    expect(self.status).toBe(200);
    expect((await members(owner)).find((row) => row.userId === owner.userId)?.role).toBe("owner");
    expect((await invitesOf(owner)).map((row) => row.id)).toContain(data.id);
  });

  test("an invite bound to an email only works for that email", async () => {
    const guest = await signUp("Bound Guest");
    const { data } = await invite(owner, "member", undefined, guest.email.toUpperCase());
    expect(data).toMatchObject({ email: guest.email, label: guest.email });
    const preview = await body<InvitationPreviewView>(await call(`/v1/invitations/${tokenOf(data.link)}`));
    expect(preview.data.email).toBe(guest.email);
    const intruder = await signUp("Intruder");
    const refused = await accept(intruder, tokenOf(data.link));
    expect(refused.status).toBe(403);
    expect((await body(refused)).error?.message).toBe(INVITATION_EMAIL_MISMATCH_MESSAGE);
    expect((await accept(guest, tokenOf(data.link))).status).toBe(200);
  });

  test("links created by someone who left or lost the invite permission stop working", async () => {
    const inviter = await joinTeam(owner, "Inviter", "admin");
    const kept = await invite(inviter, "member", "Kept");
    const demoted = await invite(inviter, "admin", "Demoted");
    const demote = await changeRole(owner, await memberIdOf(inviter), "member");
    expect(demote.status).toBe(200);
    const guest = await signUp("Orphan Guest");
    expect((await body(await accept(guest, tokenOf(demoted.data.link)))).error?.code).toBe("INVITATION_NOT_FOUND");
    expect((await members(owner)).map((row) => row.userId)).not.toContain(guest.userId);
    expect((await removeMember(owner, await memberIdOf(inviter))).status).toBe(200);
    expect((await call(`/v1/invitations/${tokenOf(kept.data.link)}`)).status).toBe(404);
    expect((await body(await accept(guest, tokenOf(kept.data.link)))).error?.code).toBe("INVITATION_NOT_FOUND");
  });

  test("a password account joins without a verified email, also in cloud mode", async () => {
    restores.push(withEnv("RUNELAY_CLOUD_MODE", true));
    const guest = await signUp("Unverified");
    const { data } = await invite(owner, "member", undefined, guest.email);
    expect((await accept(guest, tokenOf(data.link))).status).toBe(200);
  });

  test("refuses a label with @ that is not a valid email", async () => {
    for (const label of ["ana@", "ana@company", "Ana @ Design"]) {
      const refused = await invite(owner, "member", label);
      expect(refused.response.status).toBe(400);
      expect(refused.error?.code).toBe("INVALID_INPUT");
    }
    expect((await invite(owner, "member", "ana@company.com", "ana@company.com")).response.status).toBe(201);
  });

  test("tells the inviter when the invite cannot create an account", async () => {
    const email = uniqueEmail("notice");
    const stranger = await signUp("Other Team");
    expect((await invite(owner, "member", "Ana")).data.signUpBlockedBy).toBeNull();
    expect((await invite(stranger, "member", undefined, email)).data.signUpBlockedBy).toBeNull();
    restores.push(withEnv("ALLOW_SIGNUP", false));
    expect((await invite(owner, "member", "Ana")).data.signUpBlockedBy).toBe("email");
    expect((await invite(owner, "member", undefined, email)).data.signUpBlockedBy).toBeNull();
    expect((await invite(stranger, "member", undefined, email)).data.signUpBlockedBy).toBe("organization");
  });

  test("a new session lands on the newest team joined, not on the personal organization", async () => {
    const landingOf = async (email: string) => {
      const me = await call("/v1/me", { cookie: cookieOf(await signIn(email)) });
      return (await body<MeView>(me)).data.organization.id;
    };
    const guest = await signUp("Landing Guest");
    const older = await signUp("Older Team");
    expect(await landingOf(guest.email)).toBe(guest.organizationId);
    for (const team of [older, owner]) {
      const { data } = await invite(team);
      expect((await accept(guest, tokenOf(data.link))).status).toBe(200);
    }
    db.query("UPDATE member SET createdAt = '2020-01-01T00:00:00.000Z' WHERE userId = ? AND organizationId = ?").run(
      guest.userId,
      older.organizationId,
    );
    expect(await landingOf(guest.email)).toBe(owner.organizationId);
    expect(await landingOf(owner.email)).toBe(owner.organizationId);
    const fault = await withQueryFaultAsync(
      (sql) => sql.includes("role != 'owner'"),
      () => signIn(guest.email),
    );
    expect(fault.status).toBe(500);
  });

  test("refuses a write when the screen shows an organization that is no longer active", async () => {
    const guest = await joinTeam(owner, "Stale Screen");
    const write = (organizationId: string) =>
      call("/v1/api-keys", {
        method: "POST",
        cookie: guest.cookie,
        headers: { [ORGANIZATION_HEADER]: organizationId },
        json: { name: "stale" },
      });
    expect((await write(owner.organizationId)).ok).toBe(true);
    expect((await removeMember(owner, await memberIdOf(guest))).status).toBe(200);
    const refused = await write(owner.organizationId);
    expect(refused.status).toBe(409);
    expect((await body(refused)).error?.code).toBe("ORGANIZATION_CHANGED");
    const sessionRoute = await call("/v1/organizations/invitations", {
      method: "POST",
      cookie: guest.cookie,
      headers: { [ORGANIZATION_HEADER]: owner.organizationId },
      json: {},
    });
    expect((await body(sessionRoute)).error?.code).toBe("ORGANIZATION_CHANGED");
    expect((await write(ensurePersonalOrganization(guest.userId).data ?? "")).ok).toBe(true);
  });

  test("storage failures surface as STORAGE_FAILED", async () => {
    const { data } = await invite(owner);
    const token = tokenOf(data.link);
    const insert = await withQueryFaultAsync(
      (sql) => sql.startsWith("INSERT INTO organization_invites"),
      () => invite(owner),
    );
    expect(insert.error?.code).toBe("STORAGE_FAILED");
    const empty = await withQueryFaultAsync(
      (sql) => sql.startsWith("INSERT INTO organization_invites"),
      () => invite(owner),
      () => ({ get: () => null }),
    );
    expect(empty.error?.code).toBe("STORAGE_FAILED");
    const listed = await withQueryFaultAsync(
      (sql) => sql.includes("FROM organization_invites i") && sql.startsWith("SELECT i.id"),
      () => call("/v1/organizations/members?status=invited", { cookie: owner.cookie }),
    );
    expect((await body(listed)).error?.code).toBe("STORAGE_FAILED");
    const access = await withQueryFaultAsync(
      (sql) => sql.includes("SELECT m.role, r.permissions"),
      () => call("/v1/organizations/members", { cookie: owner.cookie }),
    );
    expect((await body(access)).error?.code).toBe("STORAGE_FAILED");
    const revoke = await withQueryFaultAsync(
      (sql) => sql.startsWith("UPDATE organization_invites"),
      () => call(`/v1/organizations/invitations/${data.id}`, { method: "DELETE", cookie: owner.cookie }),
    );
    expect((await body(revoke)).error?.code).toBe("STORAGE_FAILED");
    const preview = await withQueryFaultAsync(
      (sql) => sql.includes("FROM organization_invites i"),
      () => call(`/v1/invitations/${token}`),
    );
    expect((await body(preview)).error?.code).toBe("STORAGE_FAILED");
    const guest = await signUp("Fault Guest");
    for (const matches of [
      (sql: string) => sql.includes("JOIN organization o") && sql.includes("m.userId = ? AND m.organizationId = ?"),
      (sql: string) => sql.startsWith("INSERT INTO member"),
    ]) {
      const response = await withQueryFaultAsync(matches, () => accept(guest, token));
      expect((await body(response)).error?.code).toBe("STORAGE_FAILED");
    }
  });
});

describe("sign up through an invitation", () => {
  test("a valid invite opens signup when it is closed, only for the invited email", async () => {
    restores.push(withEnv("ALLOW_SIGNUP", false));
    const email = uniqueEmail("invited");
    const { data } = await invite(owner, "member", undefined, email);
    const token = tokenOf(data.link);
    const closed = await signUpRequest(uniqueEmail("closed"));
    expect(closed.status).toBe(403);
    const invalid = await signUpRequest(uniqueEmail("invalid"), { [INVITE_TOKEN_HEADER]: "not-a-token" });
    expect(invalid.status).toBe(403);
    const other = await signUpRequest(uniqueEmail("other"), { [INVITE_TOKEN_HEADER]: token });
    expect(other.status).toBe(403);
    const open = await invite(owner);
    const unbound = await signUpRequest(uniqueEmail("unbound"), { [INVITE_TOKEN_HEADER]: tokenOf(open.data.link) });
    expect(unbound.status).toBe(403);
    const response = await signUpRequest(email, { [INVITE_TOKEN_HEADER]: token });
    expect(response.status).toBe(200);
    const { user } = (await response.json()) as { user: { id: string } };
    const accepted = await call(`/v1/invitations/${token}/accept`, { method: "POST", cookie: cookieOf(response) });
    expect(accepted.status).toBe(200);
    expect((await members(owner)).find((row) => row.userId === user.id)?.role).toBe("member");
  });

  test("an invite from someone who can no longer invite does not open signup", async () => {
    const inviter = await joinTeam(owner, "Demoted Inviter", "admin");
    restores.push(withEnv("ALLOW_SIGNUP", false));
    const email = uniqueEmail("demoted");
    const { data } = await invite(inviter, "member", undefined, email);
    expect((await changeRole(owner, await memberIdOf(inviter), "member")).status).toBe(200);
    const response = await signUpRequest(email, { [INVITE_TOKEN_HEADER]: tokenOf(data.link) });
    expect(response.status).toBe(403);
  });

  test("an invite to an organization without the instance admin does not open signup", async () => {
    const inviter = await joinTeam(owner, "Side Door");
    const personal = ensurePersonalOrganization(inviter.userId).data ?? "";
    const switched = await call("/v1/organizations/active", {
      method: "POST",
      cookie: inviter.cookie,
      json: { organizationId: personal },
    });
    expect(switched.status).toBe(200);
    restores.push(withEnv("ALLOW_SIGNUP", false));
    const email = uniqueEmail("side");
    const { data } = await invite(inviter, "member", undefined, email);
    const refused = await signUpRequest(email, { [INVITE_TOKEN_HEADER]: tokenOf(data.link) });
    expect(refused.status).toBe(403);
    const { data: open } = await invite(inviter);
    expect((await accept(member, tokenOf(open.link))).status).toBe(200);
  });

  test("an expired invite does not open signup", async () => {
    restores.push(withEnv("ALLOW_SIGNUP", false));
    const email = uniqueEmail("expired");
    const { data } = await invite(owner, "member", undefined, email);
    const headers = { [INVITE_TOKEN_HEADER]: tokenOf(data.link) };
    const setExpiry = db.query("UPDATE organization_invites SET expires_at = ? WHERE id = ?");
    setExpiry.run(new Date(Date.now() - 1000).toISOString(), data.id);
    expect((await signUpRequest(email, headers)).status).toBe(403);
    setExpiry.run(data.expiresAt, data.id);
    expect((await signUpRequest(email, headers)).status).toBe(200);
  });
});
