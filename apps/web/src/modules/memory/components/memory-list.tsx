import { Brain02Icon, CheckmarkSquare02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { AnimatePresence, m } from "motion/react";
import { useState } from "react";
import { Button } from "@/components/ui/action/button";
import { LoadMoreSentinel } from "@/components/ui/data/load-more-sentinel";
import { EmptyState } from "@/components/ui/display/empty-state";
import { FadeIn } from "@/components/ui/display/fade-in";
import { Skeleton } from "@/components/ui/display/skeleton";
import { UI_SPRING } from "@/components/ui/display/spring";
import { Checkbox } from "@/components/ui/form/checkbox";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { type MemoryListFilter, memoriesQuery } from "@/modules/memory/api/memories.api";
import { memoryFoldersQuery } from "@/modules/memory/api/memory-folders.api";
import { findFolder } from "@/modules/memory/utils/memory-folders";
import { MemoryBulkBar } from "./memory-bulk-bar";
import { MemoryRow } from "./memory-row";

const PLACEHOLDERS = [0, 1, 2, 3, 4, 5];

interface MemoryListProps {
  filter: MemoryListFilter;
  selecting?: boolean;
  onSelectingChange?: (selecting: boolean) => void;
}

export function MemoryList({ filter, selecting: selectingProp, onSelectingChange }: MemoryListProps) {
  const t = useT();
  const { data: folders = [] } = useQuery(memoryFoldersQuery);
  const [ownSelecting, setOwnSelecting] = useState(false);
  const selecting = selectingProp ?? ownSelecting;
  const setSelecting = onSelectingChange ?? setOwnSelecting;
  const [selected, setSelected] = useState<string[]>([]);
  const { data, isPending, isPlaceholderData, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    ...memoriesQuery(filter),
    placeholderData: keepPreviousData,
  });

  if (isPending) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        {PLACEHOLDERS.map((item) => (
          <Skeleton key={item} className="h-16 rounded-xl bg-muted/60" />
        ))}
      </div>
    );
  }

  const memories = data?.pages.flatMap((page) => page.items) ?? [];
  const chosen = selected.filter((slug) => memories.some((memory) => memory.slug === slug));
  const allChosen = chosen.length === memories.length;

  const stop = () => {
    setSelecting(false);
    setSelected([]);
  };

  const toggle = (slug: string, next: boolean) =>
    setSelected((current) => (next ? [...current, slug] : current.filter((item) => item !== slug)));

  if (memories.length === 0) {
    return (
      <EmptyState
        icon={Brain02Icon}
        title={filter.query ? t("memory.list.emptyQueryTitle", { query: filter.query }) : t("memory.list.emptyTitle")}
        description={filter.query ? t("memory.list.emptyQueryDescription") : t("memory.list.emptyDescription")}
      />
    );
  }

  return (
    <FadeIn className={cn("-mx-3 flex flex-col transition-opacity duration-200", isPlaceholderData && "opacity-60")}>
      {(selecting || !onSelectingChange) && (
        <div className="flex min-h-9 items-center gap-3 px-3">
          {selecting ? (
            <>
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Checkbox
                  checked={allChosen ? true : chosen.length > 0 ? "indeterminate" : false}
                  onCheckedChange={(next) => setSelected(next ? memories.map((memory) => memory.slug) : [])}
                  label={t("teams.bulk.selectAll")}
                />
                <span className="truncate text-[13px] text-muted-foreground tabular-nums">
                  {chosen.length > 0 ? t.plural("teams.bulk.selected", chosen.length) : t("teams.bulk.selectAll")}
                </span>
              </div>
              <Button variant="ghost" size="sm" onClick={stop}>
                {t("common.actions.cancel")}
              </Button>
            </>
          ) : (
            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setSelecting(true)}>
              <HugeiconsIcon icon={CheckmarkSquare02Icon} strokeWidth={1.6} />
              {t("teams.bulk.select")}
            </Button>
          )}
        </div>
      )}
      <ul className="flex flex-col">
        <AnimatePresence initial={false}>
          {memories.map((memory) => (
            <m.li
              key={memory.slug}
              layout
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ ...UI_SPRING, mass: 0.7 }}
              className="list-row-lazy overflow-hidden"
            >
              <MemoryRow
                memory={memory}
                folder={findFolder(folders, memory.folderId)}
                selected={chosen.includes(memory.slug)}
                onSelectedChange={selecting ? (next) => toggle(memory.slug, next) : undefined}
              />
            </m.li>
          ))}
        </AnimatePresence>
      </ul>
      <LoadMoreSentinel active={Boolean(hasNextPage)} busy={isFetchingNextPage} onReach={() => fetchNextPage()} />
      <AnimatePresence>
        {selecting && chosen.length > 0 && <MemoryBulkBar key="bulk" slugs={chosen} folders={folders} onDone={stop} />}
      </AnimatePresence>
    </FadeIn>
  );
}
