import {
  type BulkDeleteView,
  type BulkMemoryDeleteInput,
  type BulkMemoryFolderInput,
  type BulkMemoryVisibilityInput,
  type BulkUpdateView,
  type CreateMemoryInput,
  fail,
  type ImportMemoriesInput,
  type MemoryView,
  type MemoryWriteInput,
  memoryImportItemSchema,
  ok,
  type Result,
  type UpdateMemoryInput,
} from "@runelay/shared";
import type { AuthMethod } from "@/modules/auth/types/auth.types";
import { searchContext } from "@/modules/context/services/context.service";
import {
  FOLDER_AMBIGUOUS_MESSAGE,
  MEMORY_MOVE_HIDES_MESSAGE,
  MEMORY_MOVE_OPENS_MESSAGE,
  MEMORY_PIN_FORBIDDEN_MESSAGE,
  MEMORY_SHARE_FOLDER_MESSAGE,
  SIMILAR_BODY_TERMS,
  SIMILAR_HINT,
  SIMILAR_LIMIT,
  SIMILAR_TOKEN,
} from "@/modules/memories/constants/memory.constants";
import {
  deleteMemoryRows,
  describeAccessChange,
  findMemory,
  findMissingImportFolder,
  insertMemory,
  memoryExists,
  memoryInHiddenFolder,
  memoryQuota,
  moveMemoriesToFolder,
  readMemoryBody,
  updateMemoriesOwner,
  updateMemoryRow,
  upsertMemories,
} from "@/modules/memories/repositories/memory.repository";
import type {
  MemoryImportItemView,
  MemoryImportView,
  MemoryWriteView,
  RawMemoryImportItem,
  SimilarMemoryView,
} from "@/modules/memories/types/memory.types";
import { ensureMemoryFolder, resolveMemoryFolder } from "@/modules/memory-folders/services/memory-folder.service";
import { can, ensurePermission } from "@/modules/organizations/services/permission.service";
import { importSizeQuota } from "@/shared/quota";
import { allowPrivateImport, allowPrivatize, canPrivatizeShared, ownerFor } from "@/shared/utils/visibility";

export {
  deleteMemoryRow as deleteMemory,
  describeGraph as describeMemoryGraph,
  describeHealth as describeMemoryHealth,
  findMemory,
  listMemories,
  listVersions as listMemoryVersions,
} from "@/modules/memories/repositories/memory.repository";

const allowPin = (organizationId: string, viewerId: string | null, pinned: boolean | undefined): Result<null> => {
  if (pinned === undefined) return ok(null);
  const allowed = ensurePermission(organizationId, viewerId, "memories.pin", MEMORY_PIN_FORBIDDEN_MESSAGE);
  return allowed.error ? allowed : ok(null);
};

const allowMove = (
  organizationId: string,
  slugs: string[],
  folderId: string | null,
  viewerId: string | null,
  authMethod: AuthMethod,
): Result<null> => {
  const change = describeAccessChange(organizationId, slugs, folderId, viewerId);
  if (change.error) return change;
  if (change.data.hides) {
    const allowed = ensurePermission(organizationId, viewerId, "memories.delete", MEMORY_MOVE_HIDES_MESSAGE);
    if (allowed.error) return allowed;
  }
  if (!change.data.opens) return ok(null);
  if (authMethod !== "session") return fail("FORBIDDEN", MEMORY_MOVE_OPENS_MESSAGE);
  const allowed = ensurePermission(organizationId, viewerId, "roles.manage", MEMORY_MOVE_OPENS_MESSAGE);
  return allowed.error ? allowed : ok(null);
};

export const createMemory = (
  organizationId: string,
  input: CreateMemoryInput,
  createdAt: string | null = null,
  viewerId: string | null = null,
): Result<MemoryView> => {
  const pinAllowed = allowPin(organizationId, viewerId, input.pinned || undefined);
  if (pinAllowed.error) return pinAllowed;
  const folder = ensureMemoryFolder(organizationId, input.folderId, viewerId);
  if (folder.error) return folder;
  const created = insertMemory(organizationId, input, createdAt, ownerFor(input.visibility, viewerId) ?? null);
  return created.error ? created : findMemory(organizationId, input.slug, viewerId);
};

export const updateMemory = (
  organizationId: string,
  slug: string,
  input: UpdateMemoryInput,
  viewerId: string | null = null,
  authMethod: AuthMethod = "api_key",
): Result<MemoryView> => {
  const pinAllowed = allowPin(organizationId, viewerId, input.pinned);
  if (pinAllowed.error) return pinAllowed;
  const allowed = allowPrivatize(organizationId, viewerId, "memories.delete", input.visibility, () =>
    findMemory(organizationId, slug, viewerId),
  );
  if (allowed.error) return allowed;
  const folder = ensureMemoryFolder(organizationId, input.folderId, viewerId);
  if (folder.error) return folder;
  if (input.folderId !== undefined && input.visibility !== "private") {
    const moved = allowMove(organizationId, [slug], input.folderId, viewerId, authMethod);
    if (moved.error) return moved;
  }
  if (input.visibility === "shared" && input.folderId === undefined) {
    const hidden = memoryInHiddenFolder(organizationId, slug, viewerId);
    if (hidden.error) return hidden;
    if (hidden.data) return fail("MEMORY_FOLDER_NOT_FOUND", MEMORY_SHARE_FOLDER_MESSAGE);
  }
  const updated = updateMemoryRow(organizationId, slug, input, viewerId);
  return updated.error ? updated : findMemory(organizationId, slug, viewerId);
};

export const moveMemories = (
  organizationId: string,
  input: BulkMemoryFolderInput,
  viewerId: string | null = null,
  authMethod: AuthMethod = "api_key",
): Result<BulkUpdateView> => {
  const folder = ensureMemoryFolder(organizationId, input.folderId, viewerId);
  if (folder.error) return folder;
  const allowed = allowMove(organizationId, input.slugs, input.folderId, viewerId, authMethod);
  if (allowed.error) return allowed;
  const moved = moveMemoriesToFolder(organizationId, input, viewerId);
  return moved.error ? moved : ok({ updated: moved.data });
};

export const setMemoriesVisibility = (
  organizationId: string,
  { slugs, visibility }: BulkMemoryVisibilityInput,
  viewerId: string | null = null,
): Result<BulkUpdateView> => {
  const privileged =
    visibility === "private" ? canPrivatizeShared(organizationId, viewerId, "memories.delete") : ok(true);
  if (privileged.error) return privileged;
  const owner = ownerFor(visibility, viewerId) ?? null;
  const updated = updateMemoriesOwner(organizationId, slugs, owner, viewerId, !privileged.data);
  return updated.error ? updated : ok({ updated: updated.data });
};

export const deleteMemories = (
  organizationId: string,
  { slugs }: BulkMemoryDeleteInput,
  viewerId: string | null = null,
): Result<BulkDeleteView> => {
  const deleted = deleteMemoryRows(organizationId, slugs, viewerId);
  return deleted.error ? deleted : ok({ deleted: deleted.data });
};

export const folderIdOf = (
  organizationId: string,
  { folder, folderId }: Pick<MemoryWriteInput, "folder" | "folderId">,
  viewerId: string | null = null,
): Result<string | null | undefined> => {
  if (folder === undefined) return ok(folderId);
  if (folderId !== undefined) return fail("INVALID_INPUT", FOLDER_AMBIGUOUS_MESSAGE);
  const resolved = resolveMemoryFolder(organizationId, folder, viewerId);
  return resolved.error ? resolved : ok(resolved.data.id);
};

export const findSimilarMemories = (
  organizationId: string,
  { slug, name, description, body }: Pick<MemoryWriteInput, "slug" | "name" | "description" | "body">,
  viewerId: string | null = null,
): SimilarMemoryView[] => {
  const head = `${name ?? slug.replaceAll("-", " ")} ${description ?? ""}`.match(SIMILAR_TOKEN) ?? [];
  const bodyTerms = [...new Set(body.match(SIMILAR_TOKEN))].slice(0, SIMILAR_BODY_TERMS);
  const query = [...head, ...bodyTerms].join(" ");
  if (!query) return [];
  const hits = searchContext(organizationId, { query, kind: "memory", limit: SIMILAR_LIMIT + 1 }, viewerId);
  return (hits.data ?? [])
    .filter((hit) => hit.slug !== slug)
    .slice(0, SIMILAR_LIMIT)
    .map((hit) => ({ slug: hit.slug, name: hit.name }));
};

export const writeMemory = (
  organizationId: string,
  input: MemoryWriteInput,
  createdAt?: string,
  viewerId: string | null = null,
  knownExists?: boolean,
): Result<MemoryWriteView> => {
  const { slug, folder: _folder, ...rest } = input;
  const folderId = folderIdOf(organizationId, input, viewerId);
  if (folderId.error) return folderId;
  const fields = { ...rest, folderId: folderId.data };
  const exists = knownExists === undefined ? memoryExists(organizationId, slug, viewerId) : ok(knownExists);
  if (exists.error) return exists;
  if (exists.data) {
    const updated = updateMemory(organizationId, slug, fields, viewerId);
    if (updated.error) return updated;
    const similar = findSimilarMemories(organizationId, updated.data, viewerId);
    return similar.length === 0 ? updated : ok({ ...updated.data, similar, hint: SIMILAR_HINT });
  }
  const similar = findSimilarMemories(organizationId, input, viewerId);
  const created = createMemory(
    organizationId,
    {
      slug,
      name: fields.name ?? slug,
      description: fields.description ?? "",
      type: fields.type ?? "project",
      body: fields.body,
      pinned: false,
      folderId: fields.folderId,
      visibility: fields.visibility,
    },
    createdAt ? new Date(createdAt).toISOString() : null,
    viewerId,
  );
  if (created.error || similar.length === 0) return created;
  return ok({ ...created.data, similar, hint: SIMILAR_HINT });
};

const importMemoryItem = (
  organizationId: string,
  item: RawMemoryImportItem,
  viewerId: string | null,
): MemoryImportItemView => {
  const parsed = memoryImportItemSchema.safeParse(item);
  if (!parsed.success) {
    return { slug: item.slug, status: "failed", error: parsed.error.issues.map((issue) => issue.message).join("; ") };
  }
  const { createdAt, ...input } = parsed.data;
  const stored = readMemoryBody(organizationId, input.slug, viewerId);
  if (stored.error) return { slug: input.slug, status: "failed", error: stored.error.message };
  if (stored.data === input.body) return { slug: input.slug, status: "skipped" };
  const exists = stored.data !== null;
  const written = writeMemory(organizationId, input, createdAt, viewerId, exists);
  if (written.error) return { slug: input.slug, status: "failed", error: written.error.message };
  const { similar } = written.data;
  return { slug: input.slug, status: exists ? "updated" : "created", ...(similar ? { similar } : {}) };
};

export const importMemoryItems = (
  organizationId: string,
  items: RawMemoryImportItem[],
  viewerId: string | null = null,
): MemoryImportView => {
  const results = items.map((item, index): MemoryImportItemView => {
    const size = importSizeQuota(index + 1);
    if (size.error) return { slug: item.slug, status: "failed", error: size.error.message };
    return importMemoryItem(organizationId, item, viewerId);
  });
  const count = (status: MemoryImportItemView["status"]) => results.filter((item) => item.status === status).length;
  return {
    created: count("created"),
    updated: count("updated"),
    skipped: count("skipped"),
    failed: count("failed"),
    items: results,
    ...(results.some((item) => item.similar) ? { hint: SIMILAR_HINT } : {}),
  };
};

export const importMemories = (
  organizationId: string,
  { memories }: ImportMemoriesInput,
  viewerId: string | null = null,
  authMethod: AuthMethod = "session",
) => {
  const size = importSizeQuota(memories.length);
  if (size.error) return size;
  const allowed = allowPrivateImport(memories, viewerId);
  if (allowed.error) return allowed;
  const missingFolder = findMissingImportFolder(organizationId, memories, viewerId);
  if (missingFolder.error) return missingFolder;
  const folder = ensureMemoryFolder(organizationId, missingFolder.data, viewerId);
  if (folder.error) return folder;
  const quota = memoryQuota(
    organizationId,
    memories.map(({ slug }) => slug),
  );
  if (quota.error) return quota;
  const canPin = authMethod === "session" ? can(organizationId, viewerId, "memories.pin") : ok(false);
  return canPin.error ? canPin : upsertMemories(organizationId, memories, viewerId, canPin.data);
};
