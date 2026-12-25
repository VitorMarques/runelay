import { beforeAll, describe, expect, test } from "bun:test";
import type { RoleView } from "@runelay/shared";
import { db } from "@/db/connection";
import { findCountedRoleRow } from "@/modules/organizations/repositories/role.repository";
import { withQueryFaultAsync } from "../../../../test/db-fault-helpers";
import { body, call, signUp, type TestAccount } from "../../../../test/helpers";
import { changeRole, createRole, joinTeam, memberIdOf } from "../../../../test/team-helpers";

let owner: TestAccount;
let other: TestAccount;

const patchRole = (id: string, json: Record<string, unknown>) =>
  call(`/v1/organizations/roles/${id}`, { method: "PATCH", cookie: owner.cookie, json });

const listedRole = async (id: string) => {
  const { data } = await body<RoleView[]>(await call("/v1/organizations/roles", { cookie: owner.cookie }));
  return data.filter((role) => role.id === id);
};

const isCountedRead = (sql: string) => sql.includes("AS memberCount");

beforeAll(async () => {
  owner = await signUp("Role View Owner");
  other = await signUp("Role View Other");
});

describe("role returned by writes", () => {
  test("create and update return the same role as the list without reading every role", async () => {
    const isListRead = (sql: string) => sql.includes("GROUP BY role") || sql.includes("ORDER BY created_at, name");
    const created = await withQueryFaultAsync(isListRead, () => createRole(owner, "Analyst", ["memories.write"]));
    expect(created.response.status).toBe(201);
    expect([created.data]).toEqual(await listedRole(created.data.id));

    const account = await joinTeam(owner, "Analyst User");
    expect((await changeRole(owner, await memberIdOf(owner, account), created.data.id)).status).toBe(200);
    const updated = await withQueryFaultAsync(isListRead, () => patchRole(created.data.id, { color: "pink" }));
    expect(updated.status).toBe(200);
    const { data } = await body<RoleView>(updated);
    expect(data).toMatchObject({ color: "pink", memberCount: 1 });
    expect([data]).toEqual(await listedRole(created.data.id));
  });

  test("the member count ignores the same role id in another organization", async () => {
    const { data: role } = await createRole(owner, "Shared Id", []);
    expect(findCountedRoleRow(other.organizationId, role.id).data).toBeNull();
    db.query(
      "INSERT INTO organization_roles (organization_id, id, name, permissions) VALUES (?, ?, 'Other Name', '[]')",
    ).run(other.organizationId, role.id);
    db.query("UPDATE member SET role = ? WHERE organizationId = ?").run(role.id, other.organizationId);
    const { data } = await body<RoleView>(await patchRole(role.id, { icon: "rocket" }));
    expect(data).toMatchObject({ name: "Shared Id", icon: "rocket", memberCount: 0 });
    expect(findCountedRoleRow(other.organizationId, role.id).data).toMatchObject({
      name: "Other Name",
      memberCount: 1,
    });
  });

  test("a failed or empty read after the write keeps its error code", async () => {
    const { data: role } = await createRole(owner, "Fragile", []);
    const failed = await withQueryFaultAsync(isCountedRead, () => patchRole(role.id, { color: "green" }));
    expect((await body(failed)).error?.code).toBe("STORAGE_FAILED");
    const refused = await withQueryFaultAsync(isCountedRead, () => createRole(owner, "Fragile Two", []));
    expect(refused.error?.code).toBe("STORAGE_FAILED");
    const gone = await withQueryFaultAsync(
      isCountedRead,
      () => patchRole(role.id, { color: "teal" }),
      () => ({ get: () => null }),
    );
    expect(gone.status).toBe(404);
    expect((await body(gone)).error?.code).toBe("ROLE_NOT_FOUND");
  });
});
