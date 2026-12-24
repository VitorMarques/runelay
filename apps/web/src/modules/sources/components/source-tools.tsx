import { Login03Icon, PauseIcon, Wrench01Icon } from "@hugeicons/core-free-icons";
import type { SourceView, ToolAccess } from "@runelay/shared";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { LoadMoreSentinel } from "@/components/ui/data/load-more-sentinel";
import { EmptyState } from "@/components/ui/display/empty-state";
import { SegmentedControl } from "@/components/ui/display/segmented-control";
import { Skeleton } from "@/components/ui/display/skeleton";
import { SearchField } from "@/components/ui/form/search-field";
import { translateError, useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { type SourceToolsFilter, sourceToolsQuery } from "@/modules/sources/api/sources.api";
import { SourceToolRow } from "./source-tool-row";

const PLACEHOLDERS = [0, 1, 2, 3, 4, 5];

const ACCESS_OPTIONS = ["all", "read", "write"] as const satisfies readonly ("all" | ToolAccess)[];

interface SourceToolsProps {
  source: SourceView;
  filter: SourceToolsFilter;
  onFilterChange: (next: SourceToolsFilter) => void;
}

export function SourceTools({ source, filter, onFilterChange }: SourceToolsProps) {
  const t = useT();
  const needsLogin = source.status === "needs_auth";
  const { data, error, isPending, isPlaceholderData, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useInfiniteQuery({
      ...sourceToolsQuery(source.name, filter),
      enabled: source.enabled && !needsLogin,
      placeholderData: keepPreviousData,
    });

  if (!source.enabled || needsLogin) {
    return (
      <EmptyState
        icon={source.enabled ? Login03Icon : PauseIcon}
        title={t(source.enabled ? "sources.toolList.loginTitle" : "sources.toolList.pausedTitle")}
        description={t(source.enabled ? "sources.toolList.loginDescription" : "sources.toolList.pausedDescription")}
      />
    );
  }

  const tools = data?.pages.flatMap((page) => page.items) ?? [];
  const counts = data?.pages[0]?.counts;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold">{t("sources.toolList.title")}</h2>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedControl
          label={t("sources.toolList.title")}
          value={filter.access ?? "all"}
          onChange={(next) => onFilterChange({ ...filter, access: next === "all" ? undefined : next })}
          options={ACCESS_OPTIONS.map((value) => ({
            value,
            label: t(`sources.toolList.${value}`),
            trailing: counts && <span className="text-muted-foreground tabular-nums">{counts[value]}</span>,
          }))}
        />
        <SearchField
          value={filter.query ?? ""}
          placeholder={t("sources.toolList.search")}
          onSearch={(query) => onFilterChange({ ...filter, query: query || undefined })}
          className="sm:max-w-64"
        />
      </div>

      {isPending ? (
        <div className="flex flex-col gap-1" aria-busy="true">
          {PLACEHOLDERS.map((item) => (
            <Skeleton key={item} className="h-11 rounded-lg bg-muted/60" />
          ))}
        </div>
      ) : error && !data ? (
        <p className="rounded-lg bg-destructive/10 px-3 py-2 text-[13px] break-words text-destructive">
          {translateError(error)}
        </p>
      ) : tools.length === 0 ? (
        <EmptyState
          icon={Wrench01Icon}
          title={t("sources.toolList.emptyTitle")}
          description={t("sources.toolList.emptyDescription")}
        />
      ) : (
        <ul
          className={cn(
            "-mx-3 flex flex-col gap-0.5 transition-opacity duration-200",
            isPlaceholderData && "opacity-60",
          )}
        >
          {tools.map((tool) => (
            <SourceToolRow key={tool.name} tool={tool} />
          ))}
        </ul>
      )}
      <LoadMoreSentinel active={hasNextPage} busy={isFetchingNextPage} onReach={() => fetchNextPage()} />
    </section>
  );
}
