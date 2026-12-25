import { expect, test } from "bun:test";
import { db } from "@/db/connection";
import { deleteSkillRow, insertSkill, upsertSkills } from "@/modules/skills/repositories/skill.repository";
import { resetDatabase } from "../../../../test/helpers";

const skill = (body: string) => ({ slug: "deploy", name: "Deploy", description: "", body, enabled: true, files: [] });

const indexed = () =>
  db
    .query<{ body: string }, []>("SELECT body FROM skills_fts WHERE organization_id = 'org-a' AND slug = 'deploy'")
    .all()
    .map(({ body }) => body);

test("keeps one search row per skill when a slug repeats or is recreated", () => {
  resetDatabase();
  db.query("DELETE FROM skills_fts").run();
  upsertSkills("org-a", [skill("first"), skill("second")]);
  expect(indexed()).toEqual(["second"]);
  deleteSkillRow("org-a", "deploy");
  insertSkill("org-a", skill("third"));
  expect(indexed()).toEqual(["third"]);
  upsertSkills("org-a", [skill("fourth")]);
  expect(indexed()).toEqual(["fourth"]);
});
