import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

process.env.RUNELAY_SECRET ||= "catalog-review-placeholder-secret-0123456789";

const { BUILT_IN_CATALOG } = await import("@/modules/catalog/constants/catalog.constants");
const { readCommunityFiles } = await import("@/modules/catalog/utils/community-files");
const { reviewCommunityCatalog } = await import("@/modules/catalog/utils/community-review");
const { probeMcpServer } = await import("@/modules/catalog/utils/mcp-probe");

const { values } = parseArgs({ options: { head: { type: "string" }, out: { type: "string" } } });
if (!values.head || !values.out) {
  console.error("usage: catalog-review --head <pull request checkout> --out <summary.md>");
  process.exit(2);
}

const base = join(import.meta.dir, "../../../..");
const head = resolve(values.head);
const review = await reviewCommunityCatalog({
  files: readCommunityFiles(join(head, "catalog/community")),
  baseFiles: readCommunityFiles(join(base, "catalog/community")),
  builtIn: BUILT_IN_CATALOG,
  probe: (url) => probeMcpServer(url),
});
writeFileSync(values.out, review.markdown);
console.log(review.markdown);
process.exit(review.ok ? 0 : 1);
