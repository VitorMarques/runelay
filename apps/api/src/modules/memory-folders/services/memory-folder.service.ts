import {
  type CreateMemoryFolderInput,
  type CreateRestrictedMemoryFolderInput,
  fail,
  isBuiltInRole,
  type MemoryFolderView,
  ok,
  type Result,
  type UpdateMemoryFolderAccessInput,
  type UpdateMemoryFolderInput,
} from "@runelay/shared";
import type { AuthMethod } from "@/modules/auth/types/auth.types";
import {
  FOLDER_ACCESS_OWN_ROLE_MESSAGE,
  FOLDER_ACCESS_ROLES_MESSAGE,
  FOLDER_ACCESS_ROOT_MESSAGE,
  FOLDER_MOVE_IN_FORBIDDEN_MESSAGE,
  FOLDER_MOVE_OUT_FORBIDDEN_MESSAGE,
  FOLDER_NESTING_MESSAGE,
  FOLDER_RESTRICTED_DELETE_MESSAGE,
  FOLDER_RESTRICTED_MOVE_MESSAGE,
  FOLDER_SELF_PARENT_MESSAGE,
  FOLDER_WITH_CHILDREN_MESSAGE,
  folderMissingMessage,
  folderTakenMessage,
} from "@/modules/memory-folders/constants/memory-folder.constants";
import {
  deleteFolderRow,
  describeFolderSlot,
  findFolder,
  findFolderByRef,
  findFolderView,
  insertFolder,
  listFolders,
  updateFolderRoles,
  updateFolderRow,
} from "@/modules/memory-folders/repositories/memory-folder.repository";
import type { MemoryFolderRow } from "@/modules/memory-folders/types/memory-folder.types";
import { UNRESTRICTED_ROLES } from "@/modules/organizations/constants/role.constants";
import { countRoleRows } from "@/modules/organizations/repositories/role.repository";
import { accessOf, ensurePermission, isUnrestricted } from "@/modules/organizations/services/permission.service";

export { listFolders as listMemoryFolders } from "@/modules/memory-folders/repositories/memory-folder.repository";

const folderNotFound = (id: string) => fail("MEMORY_FOLDER_NOT_FOUND", `Pasta "${id}" não encontrada.`);

const requireFolder = (organizationId: string, id: string, viewerId: string | null): Result<MemoryFolderRow> => {
  const folder = findFolder(organizationId, id, viewerId);
  if (folder.error) return folder;
  return folder.data ? ok(folder.data) : folderNotFound(id);
};

const viewOf = (organizationId: string, id: string, viewerId: string | null): Result<MemoryFolderView> => {
  const view = findFolderView(organizationId, id, viewerId);
  if (view.error) return view;
  return view.data ? ok(view.data) : folderNotFound(id);
};

const checkPlacement = (
  organizationId: string,
  id: string,
  parentId: string | null,
  name: string,
  viewerId: string | null,
): Result<null> => {
  if (parentId === id) return fail("INVALID_INPUT", FOLDER_SELF_PARENT_MESSAGE);
  if (parentId) {
    const parent = requireFolder(organizationId, parentId, viewerId);
    if (parent.error) return parent;
    if (parent.data.parentId) return fail("INVALID_INPUT", FOLDER_NESTING_MESSAGE);
  }
  const slot = describeFolderSlot(organizationId, id, parentId, name);
  if (slot.error) return slot;
  if (parentId && slot.data.children > 0) return fail("INVALID_INPUT", FOLDER_WITH_CHILDREN_MESSAGE);
  return slot.data.taken ? fail("ALREADY_EXISTS", folderTakenMessage(name)) : ok(null);
};

export const ensureMemoryFolder = (
  organizationId: string,
  folderId: string | null | undefined,
  viewerId: string | null = null,
): Result<null> => {
  if (!folderId) return ok(null);
  const folder = requireFolder(organizationId, folderId, viewerId);
  return folder.error ? folder : ok(null);
};

export const resolveMemoryFolder = (
  organizationId: string,
  ref: string,
  viewerId: string | null = null,
): Result<MemoryFolderRow> => {
  const folder = findFolderByRef(organizationId, ref.trim(), viewerId);
  if (folder.error) return folder;
  if (folder.data) return ok(folder.data);
  const folders = listFolders(organizationId, viewerId);
  if (folders.error) return folders;
  return fail(
    "MEMORY_FOLDER_NOT_FOUND",
    folderMissingMessage(
      ref,
      folders.data.map((item) => item.name),
    ),
  );
};

export const createMemoryFolder = (
  organizationId: string,
  input: CreateMemoryFolderInput,
  viewerId: string | null = null,
): Result<MemoryFolderView> => {
  const id = crypto.randomUUID();
  const placed = checkPlacement(organizationId, id, input.parentId ?? null, input.name, viewerId);
  if (placed.error) return placed;
  const inserted = insertFolder(organizationId, id, input);
  return inserted.error ? inserted : viewOf(organizationId, id, viewerId);
};

const ensureRestrictedMove = (
  organizationId: string,
  current: MemoryFolderRow,
  parentId: string,
  viewerId: string | null,
  authMethod: AuthMethod,
): Result<null> => {
  if (current.parentId === parentId) return ok(null);
  const parent = requireFolder(organizationId, parentId, viewerId);
  if (parent.error) return parent;
  if (current.restricted && !current.parentId) return fail("INVALID_INPUT", FOLDER_RESTRICTED_MOVE_MESSAGE);
  if (!current.restricted && !parent.data.restricted) return ok(null);
  const message = current.restricted ? FOLDER_MOVE_OUT_FORBIDDEN_MESSAGE : FOLDER_MOVE_IN_FORBIDDEN_MESSAGE;
  if (authMethod !== "session") return fail("FORBIDDEN", message);
  const allowed = ensurePermission(organizationId, viewerId, "roles.manage", message);
  return allowed.error ? allowed : ok(null);
};

export const updateMemoryFolder = (
  organizationId: string,
  id: string,
  input: UpdateMemoryFolderInput,
  viewerId: string | null = null,
  authMethod: AuthMethod = "api_key",
): Result<MemoryFolderView> => {
  const current = requireFolder(organizationId, id, viewerId);
  if (current.error) return current;
  if (input.name !== undefined || input.parentId !== undefined) {
    const parentId = input.parentId === undefined ? current.data.parentId : input.parentId;
    const placed = checkPlacement(organizationId, id, parentId, input.name ?? current.data.name, viewerId);
    if (placed.error) return placed;
  }
  if (input.parentId) {
    const moved = ensureRestrictedMove(organizationId, current.data, input.parentId, viewerId, authMethod);
    if (moved.error) return moved;
  }
  const updated = updateFolderRow(organizationId, id, input);
  return updated.error ? updated : viewOf(organizationId, id, viewerId);
};

const ensureAssignableRoles = (organizationId: string, viewerId: string | null, roleIds: string[]): Result<null> => {
  if (roleIds.some((id) => (UNRESTRICTED_ROLES as readonly string[]).includes(id)))
    return fail("INVALID_INPUT", FOLDER_ACCESS_ROLES_MESSAGE);
  const customIds = roleIds.filter((id) => !isBuiltInRole(id));
  if (customIds.length > 0) {
    const found = countRoleRows(organizationId, customIds);
    if (found.error) return found;
    if (found.data !== customIds.length) return fail("INVALID_INPUT", FOLDER_ACCESS_ROLES_MESSAGE);
  }
  const access = accessOf(organizationId, viewerId);
  if (access.error) return access;
  const keepsAccess = isUnrestricted(access.data) || (access.data.role !== null && roleIds.includes(access.data.role));
  return keepsAccess ? ok(null) : fail("INVALID_INPUT", FOLDER_ACCESS_OWN_ROLE_MESSAGE);
};

export const createRestrictedMemoryFolder = (
  organizationId: string,
  viewerId: string | null,
  { roleIds, ...input }: CreateRestrictedMemoryFolderInput,
): Result<MemoryFolderView> => {
  if (input.parentId) return fail("INVALID_INPUT", FOLDER_ACCESS_ROOT_MESSAGE);
  const chosen = [...new Set(roleIds)];
  const valid = ensureAssignableRoles(organizationId, viewerId, chosen);
  if (valid.error) return valid;
  const id = crypto.randomUUID();
  const placed = checkPlacement(organizationId, id, null, input.name, viewerId);
  if (placed.error) return placed;
  const inserted = insertFolder(organizationId, id, input, chosen);
  return inserted.error ? inserted : viewOf(organizationId, id, viewerId);
};

export const updateMemoryFolderAccess = (
  organizationId: string,
  viewerId: string | null,
  id: string,
  { roleIds }: UpdateMemoryFolderAccessInput,
): Result<MemoryFolderView> => {
  const folder = requireFolder(organizationId, id, viewerId);
  if (folder.error) return folder;
  if (folder.data.parentId) return fail("INVALID_INPUT", FOLDER_ACCESS_ROOT_MESSAGE);
  const chosen = roleIds && [...new Set(roleIds)];
  if (chosen) {
    const valid = ensureAssignableRoles(organizationId, viewerId, chosen);
    if (valid.error) return valid;
  }
  const updated = updateFolderRoles(organizationId, id, chosen);
  return updated.error ? updated : viewOf(organizationId, id, viewerId);
};

export const deleteMemoryFolder = (
  organizationId: string,
  id: string,
  viewerId: string | null = null,
): Result<null> => {
  const folder = requireFolder(organizationId, id, viewerId);
  if (folder.error) return folder;
  const { restricted, parentId } = folder.data;
  if (restricted && !parentId) return fail("INVALID_INPUT", FOLDER_RESTRICTED_DELETE_MESSAGE);
  const deleted = deleteFolderRow(organizationId, id, restricted ? parentId : null);
  if (deleted.error) return deleted;
  return deleted.data ? ok(null) : folderNotFound(id);
};
