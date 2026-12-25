import type {
  BulkMemoryFolderInput,
  BulkUpdateView,
  CreateMemoryFolderInput,
  CreateRestrictedMemoryFolderInput,
  MemoryFolderView,
  UpdateMemoryFolderAccessInput,
  UpdateMemoryFolderInput,
} from "@runelay/shared";
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

export const memoryFoldersQuery = queryOptions({
  queryKey: ["memories", "folders"],
  queryFn: () => api.get<MemoryFolderView[]>("/memory-folders"),
});

export const createMemoryFolder = (input: CreateMemoryFolderInput) =>
  api.post<MemoryFolderView>("/memory-folders", input);

export const createRestrictedMemoryFolder = (input: CreateRestrictedMemoryFolderInput) =>
  api.post<MemoryFolderView>("/memory-folders/restricted", input);

export const updateMemoryFolder = (id: string, input: UpdateMemoryFolderInput) =>
  api.patch<MemoryFolderView>(`/memory-folders/${encodeURIComponent(id)}`, input);

export const updateMemoryFolderAccess = (id: string, input: UpdateMemoryFolderAccessInput) =>
  api.patch<MemoryFolderView>(`/memory-folders/${encodeURIComponent(id)}/access`, input);

export const deleteMemoryFolder = (id: string) => api.delete<null>(`/memory-folders/${encodeURIComponent(id)}`);

export const moveMemoriesToFolder = (input: BulkMemoryFolderInput) =>
  api.post<BulkUpdateView>("/memories/bulk/folder", input);
