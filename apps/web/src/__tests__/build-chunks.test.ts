/// <reference types="bun" />
import { expect, test } from "bun:test";
import { join } from "node:path";
import { build, type Rolldown } from "vite";

test("groups the first load in few files and never imports the entry from another chunk", async () => {
  const root = join(import.meta.dir, "../..");
  const result = (await build({ root, logLevel: "silent", build: { write: false } })) as Rolldown.RolldownOutput;
  const chunks = result.output.filter((file) => file.type === "chunk");
  const entry = chunks.find((chunk) => chunk.isEntry);
  const isMain = (id: string) => /src[\\/]main\.tsx$/.test(id);

  expect(entry?.moduleIds.some(isMain)).toBe(true);
  expect(chunks.filter((chunk) => chunk.imports.includes(entry?.fileName ?? ""))).toEqual([]);
  expect(entry?.imports.length).toBeLessThan(10);
}, 60_000);
