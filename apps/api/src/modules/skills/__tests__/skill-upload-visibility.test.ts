import { beforeAll, describe, expect, test } from "bun:test";
import type { Page, SkillListItemView, SkillView } from "@runelay/shared";
import { db } from "@/db/connection";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../test/helpers";
import { createRole, joinTeam } from "../../../../test/team-helpers";

let writer: TestAccount;
let teammate: TestAccount;

const SHARED_PATH = "/v1/skills/upload";
const PRIVATE_PATH = "/v1/skills/upload/private";

const upload = (account: TestAccount, name: string, path = SHARED_PATH) =>
  call(path, {
    method: "POST",
    cookie: account.cookie,
    json: { filename: `${name}.md`, content: `steps by ${account.userId}` },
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
    const created = await upload(writer, "private-upload", PRIVATE_PATH);
    expect(created.status).toBe(201);
    expect((await body<SkillView>(created)).data.visibility).toBe("private");
    expect(storedOwner("private-upload")).toBe(writer.userId);
    expect((await read(writer, "private-upload")).status).toBe(200);
    expect((await read(teammate, "private-upload")).status).toBe(404);
    const listed = await body<Page<SkillListItemView>>(await call("/v1/skills", { cookie: teammate.cookie }));
    expect(listed.data.items.map(({ slug }) => slug)).not.toContain("private-upload");
  });

  test("the default upload stays shared", async () => {
    const created = await upload(writer, "shared-upload");
    expect(created.status).toBe(201);
    expect((await body<SkillView>(created)).data.visibility).toBe("shared");
    expect(storedOwner("shared-upload")).toBeNull();
    expect((await read(teammate, "shared-upload")).status).toBe(200);
  });

  test("a key keeps its owner's privacy, and a key without an owner writes nothing", async () => {
    const { id, key } = await createApiKey(writer, "upload");
    const send = (name: string) =>
      call(PRIVATE_PATH, { method: "POST", bearer: key, json: { filename: `${name}.md`, content: "steps" } });
    expect((await send("key-upload")).status).toBe(201);
    expect(storedOwner("key-upload")).toBe(writer.userId);
    db.query("DELETE FROM api_key_owners WHERE key_id = ?").run(id);
    expect((await send("ownerless-upload")).status).toBe(403);
    expect(storedOwner("ownerless-upload")).toBeUndefined();
  });

  test("an invalid document is refused without writing", async () => {
    const refused = await call(PRIVATE_PATH, {
      method: "POST",
      cookie: writer.cookie,
      json: { filename: "invalid-upload.pdf", content: "steps" },
    });
    expect(refused.status).toBe(400);
    expect(storedOwner("invalid-upload")).toBeUndefined();
  });

  test.each([
    ["shared", SHARED_PATH],
    ["private", PRIVATE_PATH],
  ])("a repeated slug never replaces or takes over a %s skill", async (visibility, path) => {
    const slug = `taken-${visibility}`;
    expect((await upload(writer, slug, path)).status).toBe(201);
    const before = storedOwner(slug);
    for (const attempt of [SHARED_PATH, PRIVATE_PATH]) expect((await upload(teammate, slug, attempt)).status).toBe(409);
    expect(storedOwner(slug)).toBe(before);
    expect((await body<SkillView>(await read(writer, slug))).data.body).toBe(`steps by ${writer.userId}`);
  });
});
