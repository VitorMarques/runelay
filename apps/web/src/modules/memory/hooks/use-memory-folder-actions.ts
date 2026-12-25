import type { CreateMemoryFolderInput, MemoryFolderView } from "@runelay/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { translate, translateError } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import {
  createMemoryFolder,
  deleteMemoryFolder,
  memoryFoldersQuery,
  updateMemoryFolder,
  updateMemoryFolderAccess,
} from "@/modules/memory/api/memory-folders.api";
import { FOLDER_ACCESS_ERROR_MS } from "@/modules/memory/constants/memory-folder.constants";
import { MemoryFolderAccessError } from "@/modules/memory/utils/memory-folder-access-error";
import {
  applyFolderChange,
  inheritedRoleIds,
  type MemoryFolderChange,
  putFolder,
} from "@/modules/memory/utils/memory-folders";

const DRAFT_PREFIX = "draft:";

export const isDraftFolder = (id: string) => id.startsWith(DRAFT_PREFIX);

interface CreateFolderInput {
  input: CreateMemoryFolderInput;
  roleIds?: string[] | null;
}

const createWithAccess = async ({ input, roleIds }: CreateFolderInput) => {
  const folder = await createMemoryFolder(input);
  if (!roleIds) return folder;
  return updateMemoryFolderAccess(folder.id, { roleIds }).catch((error: unknown) => {
    throw new MemoryFolderAccessError(folder, error);
  });
};

const updateWithAccess = async ({ id, input, roleIds }: MemoryFolderChange) => {
  const folder = input && (await updateMemoryFolder(id, input));
  if (roleIds === undefined) return;
  await updateMemoryFolderAccess(id, { roleIds }).catch((error: unknown) => {
    throw folder ? new MemoryFolderAccessError(folder, error) : error;
  });
};

export const useMemoryFolderActions = () => {
  const queryClient = useQueryClient();
  const key = memoryFoldersQuery.queryKey;

  const patch = async (change: (folders: MemoryFolderView[]) => MemoryFolderView[]) => {
    await queryClient.cancelQueries({ queryKey: key });
    const previous = queryClient.getQueryData(key);
    if (previous) queryClient.setQueryData(key, change(previous));
    return previous;
  };

  const rollback = (error: Error, previous: MemoryFolderView[] | undefined) => {
    if (!(error instanceof MemoryFolderAccessError)) {
      if (previous) queryClient.setQueryData(key, previous);
      toast(translateError(error), "error");
      return;
    }
    const { folder, reason } = error;
    if (previous) queryClient.setQueryData(key, putFolder(previous, folder));
    toast(
      translate(folder.roleIds ? "memory.folders.access.unchanged" : "memory.folders.access.stillOpen", {
        name: folder.name,
        reason: translateError(reason),
      }),
      "error",
      FOLDER_ACCESS_ERROR_MS,
    );
  };

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: ["memories", "graph"] });
  };

  const refreshContents = () => {
    queryClient.invalidateQueries({ queryKey: ["memories", "list"] });
    queryClient.invalidateQueries({ queryKey: ["memories", "detail"] });
  };

  const create = useMutation({
    mutationFn: createWithAccess,
    onMutate: ({ input, roleIds }) =>
      patch((folders) => [
        ...folders,
        {
          id: `${DRAFT_PREFIX}${crypto.randomUUID()}`,
          name: input.name,
          color: input.color,
          parentId: input.parentId ?? null,
          position: folders.length,
          memoryCount: 0,
          roleIds: input.parentId ? inheritedRoleIds(folders, input.parentId) : (roleIds ?? null),
        },
      ]),
    onSuccess: (folder) => toast(translate("memory.folders.created", { name: folder.name })),
    onError: (error, _input, previous) => rollback(error, previous),
    onSettled: refresh,
  });

  const update = useMutation({
    mutationFn: updateWithAccess,
    onMutate: (change) => patch((folders) => applyFolderChange(folders, change)),
    onSuccess: () => toast(translate("memory.folders.saved")),
    onError: (error, _change, previous) => rollback(error, previous),
    onSettled: () => {
      refresh();
      refreshContents();
    },
  });

  const remove = useMutation({
    mutationFn: (folder: MemoryFolderView) => deleteMemoryFolder(folder.id),
    onMutate: (removed) =>
      patch((folders) =>
        folders
          .filter((folder) => folder.id !== removed.id)
          .map((folder) => (folder.parentId === removed.id ? { ...folder, parentId: null } : folder)),
      ),
    onSuccess: (_data, folder) => toast(translate("memory.folders.removed", { name: folder.name })),
    onError: (error, _folder, previous) => rollback(error, previous),
    onSettled: () => {
      refresh();
      refreshContents();
    },
  });

  return { create, update, remove };
};
