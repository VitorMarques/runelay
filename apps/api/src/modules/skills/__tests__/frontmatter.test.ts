import { expect, test } from "bun:test";
import { splitFrontmatter } from "@runelay/shared/frontmatter";

for (const [label, newline] of [
  ["LF", "\n"],
  ["CRLF", "\r\n"],
] as const) {
  const document = (...lines: string[]) => lines.join(newline);

  test(`a ${label} line that only starts with three hyphens stays in the frontmatter`, () => {
    const text = document("---", "name: demo", "---note: kept", "description: Demo", "---", "body", "---", "end");
    expect(splitFrontmatter(text)).toEqual({
      meta: { name: "demo", "---note": "kept", description: "Demo" },
      body: document("body", "---", "end"),
    });
  });

  test(`a ${label} closing line accepts trailing spaces and the end of the file`, () => {
    for (const closing of ["---", "--- ", "--- \t"]) {
      expect(splitFrontmatter(document("---", "name: demo", closing, "body"))).toEqual({
        meta: { name: "demo" },
        body: "body",
      });
      expect(splitFrontmatter(document("---", "name: demo", closing))).toEqual({ meta: { name: "demo" }, body: "" });
    }
  });
}

test("a document without a closing line is all body", () => {
  const text = "---\nname: demo\n---text\nbody";
  expect(splitFrontmatter(text)).toEqual({ meta: {}, body: text });
});
