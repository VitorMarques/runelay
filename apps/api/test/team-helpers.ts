import type { CreatedInvitationView, MemberView, RoleView, TeamEntryView, TeamPermission } from "@runelay/shared";
import { body, call, signUp, type TestAccount } from "./helpers";

export const cookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

export const tokenOf = (link: string) => new URL(link).searchParams.get("token") ?? "";

export const invite = async (account: TestAccount, role = "member", label?: string, email?: string) => {
  const response = await call("/v1/organizations/invitations", {
    method: "POST",
    cookie: account.cookie,
    json: { role, label, email },
  });
  return { response, ...(await body<CreatedInvitationView>(response)) };
};

export const teamOf = async (account: TestAccount, search = "") =>
  (await body<TeamEntryView[]>(await call(`/v1/organizations/members${search}`, { cookie: account.cookie }))).data;

export const invitesOf = async (account: TestAccount) =>
  (await teamOf(account, "?status=invited")).flatMap((entry) => (entry.kind === "invite" ? [entry] : []));

export const accept = (account: TestAccount, token: string) =>
  call(`/v1/invitations/${token}/accept`, { method: "POST", cookie: account.cookie });

export const joinTeam = async (
  owner: TestAccount,
  name: string,
  role = "member",
): Promise<TestAccount> => {
  const { data } = await invite(owner, role);
  const guest = await signUp(name);
  const accepted = await accept(guest, tokenOf(data.link));
  if (!accepted.ok) throw new Error(`accept failed: ${accepted.status} ${await accepted.text()}`);
  return { ...guest, organizationId: owner.organizationId };
};

export const createRole = async (account: TestAccount, name: string, permissions: TeamPermission[]) => {
  const response = await call("/v1/organizations/roles", { method: "POST", cookie: account.cookie, json: { name, permissions } });
  return { response, ...(await body<RoleView>(response)) };
};

export const memberIdOf = async (owner: TestAccount, account: TestAccount) => {
  const response = await call("/v1/organizations/members?status=member", { cookie: owner.cookie });
  return (await body<MemberView[]>(response)).data.find((row) => row.userId === account.userId)?.id ?? "";
};

export const changeRole = (actor: TestAccount, memberId: string, role: string) =>
  call(`/v1/organizations/members/${memberId}`, { method: "PATCH", cookie: actor.cookie, json: { role } });
