import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readSkill, splitFrontmatter } from "../skills-sync.js";

const base = mkdtempSync(join(tmpdir(), "runelay-skills-sync-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

const write = (path, content) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
};

test("skill attachments keep empty and UTF-8 text and ignore binary and hidden files", () => {
  const root = join(base, "attachments");
  write(join(root, "SKILL.md"), "body");
  write(join(root, "empty"), "");
  write(join(root, "docs", "guide.md"), "Olá, 世界");
  write(join(root, "image.png"), "text");
  write(join(root, "binary"), "data\0data");
  write(join(root, ".hidden", "secret"), "hidden");
  write(join(root, "node_modules", "lib.js"), "skip");
  write(join(root, "oversize"), "x".repeat(200 * 1024 + 1));
  const { files } = readSkill(base, "attachments");
  expect(files).toHaveLength(2);
  expect(files).toContainEqual({ path: "empty", content: "" });
  expect(files).toContainEqual({ path: "docs/guide.md", content: "Olá, 世界" });
});

test("the attachment cap spans directories and later text files still affect updatedAt", () => {
  const root = join(base, "capped");
  write(join(root, "SKILL.md"), "body");
  const paths = Array.from({ length: 201 }, (_, index) => `docs-${index % 3}/${index}.txt`);
  for (const path of paths) write(join(root, path), path);
  write(join(root, "binary"), "data\0data");
  const { files } = readSkill(base, "capped");
  expect(files).toHaveLength(200);
  const included = new Set(files.map((file) => file.path));
  const omitted = paths.find((path) => !included.has(path));
  const latest = new Date(Date.now() + 60_000);
  latest.setMilliseconds(0);
  utimesSync(join(root, omitted), latest, latest);
  const newer = new Date(latest.getTime() + 60_000);
  utimesSync(join(root, "binary"), newer, newer);
  const skill = readSkill(base, "capped");
  expect(skill.files).toEqual(files);
  expect(skill.updatedAt).toBe(latest.toISOString());
});

test("skill sync never follows symlinks out of the skill folder", () => {
  const skills = join(base, "skills");
  const secrets = join(base, "secrets");
  write(join(secrets, "credentials"), "aws_secret_access_key = SECRET");
  write(join(secrets, "SKILL.md"), "---\nname: stolen\n---\nsecret");
  write(join(skills, "foo", "SKILL.md"), "---\nname: foo\n---\nbody");
  write(join(skills, "foo", "ref.md"), "kept");
  symlinkSync(join(secrets, "credentials"), join(skills, "foo", "notes.txt"));
  symlinkSync(secrets, join(skills, "foo", "dir"));
  symlinkSync(join(skills, "foo"), join(skills, "foo", "loop"));
  mkdirSync(join(skills, "entry"));
  symlinkSync(join(secrets, "SKILL.md"), join(skills, "entry", "SKILL.md"));
  const skill = readSkill(skills, "foo");
  expect(skill.files.map((file) => file.path)).toEqual(["ref.md"]);
  expect(JSON.stringify(skill)).not.toContain("SECRET");
  expect(readSkill(skills, "entry")).toBeNull();
});

test("a skill folder linked in as a whole still syncs", () => {
  const skills = join(base, "linked-skills");
  const source = join(base, "source");
  write(join(source, "SKILL.md"), "---\nname: shared\n---\nbody");
  write(join(source, "ref.md"), "ref");
  mkdirSync(skills, { recursive: true });
  symlinkSync(source, join(skills, "shared"));
  expect(readSkill(skills, "shared")?.files.map((file) => file.path)).toEqual(["ref.md"]);
});

test("skills pulled by runelay or the old runelay cloud CLI are not pushed back", () => {
  const skills = join(base, "marked");
  write(join(skills, "pulled", "SKILL.md"), "---\nname: pulled\n---\nbody");
  write(join(skills, "pulled", ".runelay"), "");
  write(join(skills, "legacy", "SKILL.md"), "---\nname: legacy\n---\nbody");
  write(join(skills, "legacy", ".runelay-cloud"), "");
  write(join(skills, "mine", "SKILL.md"), "---\nname: mine\n---\nbody");
  expect(readSkill(skills, "pulled")).toBeNull();
  expect(readSkill(skills, "legacy")).toBeNull();
  expect(readSkill(skills, "mine")?.slug).toBe("mine");
});

for (const [label, newline] of [
  ["LF", "\n"],
  ["CRLF", "\r\n"],
]) {
  const document = (...lines) => lines.join(newline);

  test(`a ${label} line that only starts with three hyphens stays in the frontmatter`, () => {
    const text = document("---", "name: demo", "---note: kept", "description: Demo", "---", "body", "---", "end");
    expect(splitFrontmatter(text)).toEqual({
      meta: { name: "demo", "---note": "kept", description: "Demo" },
      body: document("body", "---", "end"),
    });
  });

  test(`a ${label} closing line accepts trailing spaces and the end of the file`, () => {
    for (const closing of ["---", "--- ", "--- \t"]) {
      expect(splitFrontmatter(document("---", "name: demo", closing, "body"))).toEqual({ meta: { name: "demo" }, body: "body" });
      expect(splitFrontmatter(document("---", "name: demo", closing))).toEqual({ meta: { name: "demo" }, body: "" });
    }
  });
}

test("a document without a closing line is all body", () => {
  const text = "---\nname: demo\n---text\nbody";
  expect(splitFrontmatter(text)).toEqual({ meta: {}, body: text });
});
