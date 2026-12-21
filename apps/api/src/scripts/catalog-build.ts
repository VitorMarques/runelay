import { writeFileSync } from "node:fs";
import { join } from "node:path";

process.env.RUNELAY_SECRET ||= "catalog-build-placeholder-secret-0123456789";

const { communityJsonSchema } = await import("@runelay/shared");
const { BUILT_IN_CATALOG } = await import("@/modules/catalog/constants/catalog.constants");
const { validateCommunityFiles } = await import("@/modules/catalog/utils/community-catalog");
const { readCommunityFiles, readRegularFile } = await import("@/modules/catalog/utils/community-files");

const root = join(import.meta.dir, "../../../..");
const check = process.argv.includes("--check");
const catalog = validateCommunityFiles(readCommunityFiles(join(root, "catalog/community")), BUILT_IN_CATALOG);
for (const error of catalog.errors) console.error(error);
if (catalog.errors.length > 0) process.exit(1);

const outputs = [
  ["catalog/community.schema.json", `${JSON.stringify(communityJsonSchema(), null, 2)}\n`],
] as const;

const stale = outputs.filter(([path, content]) => readRegularFile(join(root, path)) !== content);
if (check) {
  for (const [path] of stale) console.error(`${path} is out of sync: run bun run catalog:build`);
  process.exit(stale.length > 0 ? 1 : 0);
}
for (const [path, content] of stale) writeFileSync(join(root, path), content);
console.log(`${catalog.entries.length} community entries, ${stale.length} file(s) written`);
