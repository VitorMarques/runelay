import {
  type ContextBriefInput,
  type ContextBriefView,
  type ContextHitView,
  type ContextSearchInput,
  type MemoryFolderView,
  ok,
  type Result,
} from "@runelay/shared";
import {
  BRIEF_CLAUDE_SKILL_HINT,
  BRIEF_COMMENT_MARK,
  BRIEF_DESCRIPTION_MAX_CHARS,
  BRIEF_FIELD_CONTROL,
  BRIEF_FOLDER_HINT,
  BRIEF_FOLDER_LIST_BUDGET,
  BRIEF_FOOTER,
  BRIEF_MAX_CHARS,
  BRIEF_MEMORY_SHARE,
  BRIEF_MEMORY_TITLE,
  BRIEF_NAME_MAX_CHARS,
  BRIEF_PINNED_TITLE,
  BRIEF_PINNED_TRUNCATED,
  BRIEF_SKILL_TITLE,
  BRIEF_TITLE,
  BRIEF_TRUNCATED,
  BRIEF_UNFILED_TITLE,
  FOLDER_INSTRUCTIONS,
  MEMORY_TYPE_TITLES,
  PINNED_TRUNCATED,
  SEARCH_BODY_HITS,
} from "@/modules/context/constants/context.constants";
import {
  listPinnedMemories,
  loadBriefSources,
  memoryBodies,
  searchContext,
} from "@/modules/context/repositories/context.repository";
import type { MemoryIndexRow, PinnedMemoryRow, SkillIndexRow } from "@/modules/context/types/context.types";
import { listFolders } from "@/modules/memory-folders/repositories/memory-folder.repository";
import { resolveMemoryFolder } from "@/modules/memory-folders/services/memory-folder.service";

export { searchContext };

export const searchContextWithBodies = (
  organizationId: string,
  input: ContextSearchInput,
  viewerId: string | null = null,
): Result<(ContextHitView & { body?: string })[]> => {
  const hits = searchContext(organizationId, input, viewerId);
  if (hits.error) return hits;
  const top = hits.data
    .filter((hit) => hit.kind === "memory")
    .slice(0, SEARCH_BODY_HITS)
    .map((hit) => hit.slug);
  const bodies = memoryBodies(organizationId, top, viewerId);
  if (bodies.error) return bodies;
  return ok(
    hits.data.map((hit) => {
      const body = hit.kind === "memory" ? bodies.data.get(hit.slug) : undefined;
      return body === undefined ? hit : { ...hit, body };
    }),
  );
};

const firstSentence = (text: string) => (text.split(/(?<=[.!?])\s/)[0] ?? "").trim().slice(0, 200);

const stripCommentMarks = (text: string): string => {
  const stripped = text.replace(BRIEF_COMMENT_MARK, "");
  return stripped === text ? text : stripCommentMarks(stripped);
};

const briefField = (text: string, max: number) =>
  stripCommentMarks(text.replace(BRIEF_FIELD_CONTROL, " ")).replace(/\s+/g, " ").trim().slice(0, max);

const briefName = (name: string) => briefField(name, BRIEF_NAME_MAX_CHARS);

const briefDescription = (description: string) => briefField(description, BRIEF_DESCRIPTION_MAX_CHARS);

const fitLines = (title: string, lines: string[], budget: number, truncated = BRIEF_TRUNCATED) => {
  const kept: string[] = [title];
  let used = title.length + 1;
  for (const line of lines) {
    if (used + line.length + 1 + truncated.length > budget) {
      kept.push(truncated);
      break;
    }
    kept.push(line);
    used += line.length + 1;
  }
  return kept.join("\n");
};

const pinnedLines = (pinned: PinnedMemoryRow[]) =>
  pinned.map(({ slug, name, description }) => {
    const summary = briefDescription(description);
    const compact = `- **${briefName(name)}** (\`${slug}\`)`;
    return { compact, full: summary ? `${compact}: ${summary}` : compact };
  });

const renderPinned = (pinned: PinnedMemoryRow[], budget: number) => {
  if (pinned.length === 0) return "";
  const lines = pinnedLines(pinned);
  const complete = [BRIEF_PINNED_TITLE, ...lines.map(({ full }) => full)].join("\n");
  if (complete.length <= budget) return complete;
  const compactLines = lines.map(({ compact }) => compact);
  let spare = budget - [BRIEF_PINNED_TITLE, ...compactLines, BRIEF_PINNED_TRUNCATED].join("\n").length;
  if (spare < 0) return fitLines(BRIEF_PINNED_TITLE, compactLines, budget, BRIEF_PINNED_TRUNCATED);
  const fitted = lines.map(({ compact, full }) => {
    const extra = full.length - compact.length;
    if (extra > spare) return compact;
    spare -= extra;
    return full;
  });
  return [BRIEF_PINNED_TITLE, ...fitted, BRIEF_PINNED_TRUNCATED].join("\n");
};

const memoryLine = (memory: MemoryIndexRow) => {
  const summary = briefDescription(memory.description);
  return `- ${briefName(memory.name)} (\`${memory.slug}\`)${summary ? `: ${summary}` : ""}`;
};

const orderFolders = (folders: MemoryFolderView[]) =>
  folders
    .filter((folder) => !folders.some((item) => item.id === folder.parentId))
    .flatMap((root) => [root, ...folders.filter((folder) => folder.parentId === root.id)]);

const folderLabel = (folder: MemoryFolderView, folders: MemoryFolderView[]) => {
  const parent = folders.find((item) => item.id === folder.parentId);
  return parent ? `${briefName(parent.name)} / ${briefName(folder.name)}` : briefName(folder.name);
};

const typeLines = (memories: MemoryIndexRow[]) =>
  memories.flatMap((memory, index) =>
    memories[index - 1]?.type === memory.type
      ? [memoryLine(memory)]
      : [`### ${MEMORY_TYPE_TITLES[memory.type]}`, memoryLine(memory)],
  );

const isUnfiled = ({ folderId }: MemoryIndexRow, folders: MemoryFolderView[]) =>
  !folders.some((folder) => folder.id === folderId);

const folderGroups = (memories: MemoryIndexRow[], folders: MemoryFolderView[]) =>
  [
    ...orderFolders(folders).map((folder) => ({
      title: folderLabel(folder, folders),
      items: memories.filter((memory) => memory.folderId === folder.id),
    })),
    { title: BRIEF_UNFILED_TITLE, items: memories.filter((memory) => isUnfiled(memory, folders)) },
  ]
    .filter((group) => group.items.length > 0)
    .map((group) => ({ header: `### ${group.title} (${group.items.length})`, lines: group.items.map(memoryLine) }));

const fairShares = (sizes: number[], budget: number) => {
  const shares = sizes.map(() => 0);
  const order = sizes.map((size, index) => ({ size, index })).sort((a, b) => a.size - b.size);
  let left = budget;
  order.forEach(({ size, index }, position) => {
    const share = Math.min(size, Math.floor(left / (order.length - position)));
    shares[index] = share;
    left -= share;
  });
  return shares;
};

const renderMemories = (memories: MemoryIndexRow[], folders: MemoryFolderView[], budget: number) => {
  if (folders.length === 0) return fitLines(BRIEF_MEMORY_TITLE, typeLines(memories), budget);
  const groups = folderGroups(memories, folders);
  const sizes = groups.map(({ header, lines }) => [header, ...lines].join("\n").length + 1 + BRIEF_TRUNCATED.length);
  const shares = fairShares(sizes, budget - BRIEF_MEMORY_TITLE.length - 1);
  return [
    BRIEF_MEMORY_TITLE,
    ...groups.map(({ header, lines }, index) => fitLines(header, lines, shares[index] ?? 0)),
  ].join("\n");
};

const scopeToFolder = (memories: MemoryIndexRow[], folders: MemoryFolderView[], folderId: string) => {
  const scoped = folders.filter((folder) => folder.id === folderId || folder.parentId === folderId);
  const ids = new Set(scoped.map((folder) => folder.id));
  return {
    memories: memories.filter((memory) => isUnfiled(memory, folders) || ids.has(memory.folderId ?? "")),
    folders: scoped,
  };
};

const folderHint = (folders: MemoryFolderView[], budget: number) => {
  if (folders.length === 0) return "";
  const list = orderFolders(folders).map((folder) => `${folderLabel(folder, folders)} (${folder.memoryCount})`);
  const hint = `${FOLDER_INSTRUCTIONS}: ${list.join(", ")}.`;
  const limit = Math.floor(budget / 2);
  return hint.length > limit ? `${hint.slice(0, Math.max(0, limit - 3))}...` : hint;
};

const skillLines = (skills: SkillIndexRow[]) =>
  skills.map((skill) => {
    const summary = firstSentence(briefDescription(skill.description));
    return `- ${briefName(skill.name)} (\`${skill.slug}\`)${summary ? `: ${summary}` : ""}`;
  });

export const pinnedInstructions = (
  organizationId: string,
  budget: number,
  viewerId: string | null = null,
): Result<string> => {
  const pinned = listPinnedMemories(organizationId, viewerId);
  if (pinned.error) return pinned;
  const folders = listFolders(organizationId, viewerId);
  if (folders.error) return folders;
  const hint = folderHint(folders.data, budget);
  const lines = pinned.data.map(({ slug, name }) => `- ${briefName(name)} (${slug})`);
  const rules = lines.length
    ? fitLines(BRIEF_PINNED_TITLE, lines, budget - (hint ? hint.length + 2 : 0), PINNED_TRUNCATED)
    : "";
  return ok([rules, hint].filter(Boolean).join("\n\n"));
};

export const buildBrief = (
  organizationId: string,
  { client: requestedClient, folder, scope }: ContextBriefInput,
  viewerId: string | null = null,
): Result<ContextBriefView> => {
  const client = requestedClient ?? "claude";
  const target = folder ? resolveMemoryFolder(organizationId, folder, viewerId) : null;
  if (target?.error) return target;
  const sources = loadBriefSources(organizationId, viewerId);
  if (sources.error) return sources;
  const { pinned, skills, folders } = sources.data;
  const folderId = target?.data?.id;
  const index = folderId ? scopeToFolder(sources.data.memories, folders, folderId) : sources.data;
  if (scope === "index") {
    const markdown = index.memories.length
      ? renderMemories(index.memories, index.folders, BRIEF_MAX_CHARS)
      : BRIEF_MEMORY_TITLE;
    return ok({ client, markdown, pinnedCount: 0, skillCount: 0 });
  }
  const hint = folderHint(folders, BRIEF_FOLDER_LIST_BUDGET);
  const pointToSkills = skills.length > 0 && requestedClient === "claude";
  const listSkills = skills.length > 0 && !pointToSkills;
  const footer = [BRIEF_FOOTER, folders.length ? BRIEF_FOLDER_HINT : "", pointToSkills ? BRIEF_CLAUDE_SKILL_HINT : ""]
    .filter(Boolean)
    .join("\n");
  const memoryFloor = index.memories.length ? fitLines(BRIEF_MEMORY_TITLE, [BRIEF_TRUNCATED], 0).length : 0;
  const skillFloor = listSkills ? fitLines(BRIEF_SKILL_TITLE, [BRIEF_TRUNCATED], 0).length : 0;
  const fixed = [BRIEF_TITLE, hint, footer].join("\n\n").length + memoryFloor + skillFloor + 8;
  const head = [BRIEF_TITLE, renderPinned(pinned, BRIEF_MAX_CHARS - fixed), hint].filter(Boolean).join("\n\n");
  const budget = Math.max(0, BRIEF_MAX_CHARS - head.length - footer.length - 8);
  const memoryBudget = Math.floor(budget * (listSkills ? BRIEF_MEMORY_SHARE : 1));
  const grouped = index.memories.length ? renderMemories(index.memories, index.folders, memoryBudget) : "";
  const memorySection =
    grouped.length > budget - skillFloor ? renderMemories(index.memories, [], budget - skillFloor) : grouped;
  const skillBudget = budget - memorySection.length;
  const skillSection = listSkills ? fitLines(BRIEF_SKILL_TITLE, skillLines(skills), skillBudget) : "";
  const markdown = [head, memorySection, skillSection, footer].filter(Boolean).join("\n\n");
  return ok({ client, markdown, pinnedCount: pinned.length, skillCount: skills.length });
};
