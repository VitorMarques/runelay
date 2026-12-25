import type { BulkMemoryFolderInput, MemoryListItemView, MemoryView, Page } from "@runelay/shared";
import { type InfiniteData, type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { translateError, translatePlural } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { memoryQuery } from "@/modules/memory/api/memories.api";
import { moveMemoriesToFolder } from "@/modules/memory/api/memory-folders.api";

type ListData = InfiniteData<Page<MemoryListItemView>>;

interface MoveSnapshot {
  lists: [QueryKey, ListData | undefined][];
  details: [QueryKey, MemoryView | undefined][];
}

export const useMoveMemories = () => {
  const queryClient = useQueryClient();

  const snapshot = async ({ slugs, folderId }: BulkMemoryFolderInput): Promise<MoveSnapshot> => {
    await queryClient.cancelQueries({ queryKey: ["memories", "list"] });
    const lists = queryClient.getQueriesData<ListData>({ queryKey: ["memories", "list"] });
    for (const [key, data] of lists) {
      if (!data) continue;
      queryClient.setQueryData<ListData>(key, {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.map((item) => (slugs.includes(item.slug) ? { ...item, folderId } : item)),
        })),
      });
    }
    const details = slugs.map((slug): [QueryKey, MemoryView | undefined] => {
      const key = memoryQuery(slug).queryKey;
      const memory = queryClient.getQueryData(key);
      if (memory) queryClient.setQueryData(key, { ...memory, folderId });
      return [key, memory];
    });
    return { lists, details };
  };

  return useMutation({
    mutationFn: moveMemoriesToFolder,
    onMutate: snapshot,
    onSuccess: ({ updated }) => toast(translatePlural("memory.folders.moved", updated)),
    onError: (error, _input, previous) => {
      for (const [key, data] of [...(previous?.lists ?? []), ...(previous?.details ?? [])])
        queryClient.setQueryData(key, data);
      toast(translateError(error), "error");
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["memories", "list"] });
      queryClient.invalidateQueries({ queryKey: ["memories", "detail"] });
      queryClient.invalidateQueries({ queryKey: ["memories", "folders"] });
      queryClient.invalidateQueries({ queryKey: ["memories", "graph"] });
    },
  });
};
