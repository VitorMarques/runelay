import { join } from "node:path";
import { readCommunityFiles } from "@/modules/catalog/utils/community-files";

const parse = (content: string | null): unknown[] => {
  try {
    return content === null ? [] : [JSON.parse(content)];
  } catch {
    return [];
  }
};

export const embedCommunityCatalog = (): unknown[] =>
  readCommunityFiles(join(import.meta.dir, "../../../../../../catalog/community"))
    .filter((file) => file.name.endsWith(".json"))
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((file) => parse(file.content));
