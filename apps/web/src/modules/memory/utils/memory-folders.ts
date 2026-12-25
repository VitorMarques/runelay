import type { MemoryFolderView, RoleView, UpdateMemoryFolderInput } from "@runelay/shared";
import { FOLDER_ACCESS_ALWAYS } from "@/modules/memory/constants/memory-folder.constants";

export const orderFolders = (folders: MemoryFolderView[]) =>
  folders
    .filter((folder) => folder.parentId === null)
    .flatMap((root) => [root, ...folders.filter((folder) => folder.parentId === root.id)]);

export const findFolder = (folders: MemoryFolderView[] | undefined, id: string | null | undefined) =>
  id ? folders?.find((folder) => folder.id === id) : undefined;

export const folderTotal = (folder: MemoryFolderView, folders: MemoryFolderView[]) =>
  folders.reduce(
    (total, child) => (child.parentId === folder.id ? total + child.memoryCount : total),
    folder.memoryCount,
  );

export const isRestrictedRoot = (folder: MemoryFolderView | undefined) =>
  folder?.parentId === null && folder.roleIds !== null;

export const sameRoleIds = (left: string[] | null, right: string[] | null) =>
  left === right ||
  (left !== null && right !== null && left.length === right.length && left.every((id) => right.includes(id)));

export const assignableRoleIds = (roleIds: string[] | null, roles: RoleView[] | undefined) =>
  roleIds && roles
    ? roleIds.filter((id) => !FOLDER_ACCESS_ALWAYS.includes(id) && roles.some((role) => role.id === id))
    : roleIds;

export const inheritedRoleIds = (folders: MemoryFolderView[], parentId: string | null | undefined) =>
  findFolder(folders, parentId)?.roleIds ?? null;

export interface MemoryFolderChange {
  id: string;
  input?: UpdateMemoryFolderInput;
  roleIds?: string[] | null;
}

export const applyFolderChange = (folders: MemoryFolderView[], { id, input, roleIds }: MemoryFolderChange) => {
  const target = findFolder(folders, id);
  if (!target) return folders;
  const parentId = input?.parentId === undefined ? target.parentId : input.parentId;
  const keepsAccess = parentId === null || parentId === target.parentId;
  const inherited = keepsAccess ? target.roleIds : inheritedRoleIds(folders, parentId);
  const access = roleIds === undefined ? inherited : roleIds;
  return folders.map((folder) => {
    if (folder.id === id) return { ...folder, ...input, roleIds: access };
    return folder.parentId === id ? { ...folder, roleIds: access } : folder;
  });
};

export const putFolder = (folders: MemoryFolderView[], saved: MemoryFolderView) =>
  folders.some((folder) => folder.id === saved.id)
    ? folders.map((folder) => (folder.id === saved.id ? saved : folder))
    : [...folders, saved];
