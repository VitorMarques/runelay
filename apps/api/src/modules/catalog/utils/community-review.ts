import type { CatalogSection } from "@/modules/catalog/types/catalog.types";
import { type CommunityFile, validateCommunityFiles } from "@/modules/catalog/utils/community-catalog";
import type { ProbeResult } from "@/modules/catalog/utils/mcp-probe";

export const REVIEW_MARKER = "<!-- runelay-catalog-review -->";

export interface CommunityReviewInput {
  files: readonly CommunityFile[];
  baseFiles: readonly CommunityFile[];
  builtIn: readonly CatalogSection[];
  probe: (url: string) => Promise<ProbeResult>;
}

export interface CommunityReview {
  ok: boolean;
  markdown: string;
}

const cell = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll("@", "&#64;")
    .replaceAll("|", "\\|")
    .replaceAll(/\s+/g, " ");

export const reviewCommunityCatalog = async ({
  files,
  baseFiles,
  builtIn,
  probe,
}: CommunityReviewInput): Promise<CommunityReview> => {
  const catalog = validateCommunityFiles(files, builtIn);
  const errors = [...catalog.errors];
  const base = new Map(baseFiles.map((file) => [file.name, file.content]));
  const changed = catalog.entries.filter(
    (entry) => base.get(`${entry.id}.json`) !== files.find((file) => file.name === `${entry.id}.json`)?.content,
  );
  const rows: string[] = [];
  for (const entry of changed) {
    const result = await probe(entry.url);
    const problems = !result.ok
      ? [`probe failed: ${result.reason}`]
      : [
          result.auth !== entry.auth && `declares auth "${entry.auth}" but the server answered as "${result.auth}"`,
          result.auth === "none" && result.tools.length === 0 && "the server lists no tools",
          entry.auth === "none" && entry.tools.length === 0 && "tools must list the server tools when auth is none",
        ].filter((problem) => typeof problem === "string");
    for (const problem of problems) errors.push(`${entry.id}.json: ${problem}`);
    const detected = result.ok ? result.auth : "unreachable";
    const tools = result.ok && result.auth === "none" ? String(result.tools.length) : "-";
    rows.push(
      `| ${entry.id} | ${cell(entry.name)} | ${entry.auth} | ${detected} | ${tools} | ${problems.length ? "fail" : "pass"} |`,
    );
  }
  const ok = errors.length === 0;
  const markdown = [
    REVIEW_MARKER,
    `### Catalog review: ${ok ? "passed" : "failed"}`,
    "",
    rows.length
      ? [
          "| Entry | Name | Declared auth | Detected auth | Tools | Probe |",
          "| --- | --- | --- | --- | --- | --- |",
          ...rows,
        ]
          .join("\n")
          .concat("\n")
      : "No new or changed community entries to probe.\n",
    ...(ok
      ? ["Schema and uniqueness are in order."]
      : ["**Problems**", "", ...errors.map((error) => `- ${cell(error)}`)]),
    "",
  ].join("\n");
  return { ok, markdown };
};
