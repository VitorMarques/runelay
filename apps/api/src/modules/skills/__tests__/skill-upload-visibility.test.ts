import { beforeAll, describe, expect, test } from "bun:test";
import type { Page, SkillListItemView, SkillView } from "@runelay/shared";
import { db } from "@/db/connection";
import { body, call, signUp, type TestAccount } from "../../../../test/helpers";
import { createRole, joinTeam } from "../../../../test/team-helpers";

let writer: TestAccount;
let teammate: TestAccount;

const upload = (account: TestAccount, name: string, extra: Record<string, unknown> = {}) =>
  call("/v1/skills/upload", {
    method: "POST",
    cookie: account.cookie,
    json: { filename: `${name}.md`, content: `steps by ${account.userId}`, ...extra },
  });

const read = (account: TestAccount, slug: string) => call(`/v1/skills/${slug}`, { cookie: account.cookie });

const storedOwner = (slug: string) =>
  db
    .query<{ owner_user_id: string | null }, [string, string]>(
      "SELECT owner_user_id FROM skills WHERE organization_id = ? AND slug = ?",
    )
    .get(writer.organizationId, slug)?.owner_user_id;

beforeAll(async () => {
  const owner = await signUp("Upload Owner");
  const { data: role } = await createRole(owner, "Upload Writer", ["skills.write"]);
  writer = await joinTeam(owner, "Upload Writer", role.id);
  teammate = await joinTeam(owner, "Upload Teammate", role.id);
});

describe("skill upload visibility", () => {
  test("a private upload belongs to its author from the first write, with only skills.write", async () => {
    const created = await upload(writer, "private-upload", { visibility: "private" });
    expect(created.status).toBe(201);
    expect((await body<SkillView>(created)).data.visibility).toBe("private");
    expect(storedOwner("private-upload")).toBe(writer.userId);
    expect((await read(writer, "private-upload")).status).toBe(200);
    expect((await read(teammate, "private-upload")).status).toBe(404);
    const listed = await body<Page<SkillListItemView>>(await call("/v1/skills", { cookie: teammate.cookie }));
    expect(listed.data.items.map(({ slug }) => slug)).not.toContain("private-upload");
  });

  test.each([{}, { visibility: "shared" }])("an upload with %p is shared", async (extra) => {
    const slug = `shared-upload-${Object.keys(extra).length}`;
    const created = await upload(writer, slug, extra);
    expect(created.status).toBe(201);
    expect((await body<SkillView>(created)).data.visibility).toBe("shared");
    expect(storedOwner(slug)).toBeNull();
    expect((await read(teammate, slug)).status).toBe(200);
  });

  test("an unknown visibility is refused without writing", async () => {
    expect((await upload(writer, "invalid-upload", { visibility: "secret" })).status).toBe(400);
    expect(storedOwner("invalid-upload")).toBeUndefined();
  });

  test.each(["shared", "private"])("a repeated slug never replaces or takes over a %s skill", async (visibility) => {
    const slug = `taken-${visibility}`;
    expect((await upload(writer, slug, { visibility })).status).toBe(201);
    const before = storedOwner(slug);
    for (const attempt of ["shared", "private"])
      expect((await upload(teammate, slug, { visibility: attempt })).status).toBe(409);
    expect(storedOwner(slug)).toBe(before);
    expect((await body<SkillView>(await read(writer, slug))).data.body).toBe(`steps by ${writer.userId}`);
  });
});
