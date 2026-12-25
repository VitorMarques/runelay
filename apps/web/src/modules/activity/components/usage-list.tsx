import { Activity01Icon } from "@hugeicons/core-free-icons";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { AnimatePresence, m } from "motion/react";
import { LoadMoreSentinel } from "@/components/ui/data/load-more-sentinel";
import { EmptyState } from "@/components/ui/display/empty-state";
import { RouteError } from "@/components/ui/display/route-error";
import { Skeleton } from "@/components/ui/display/skeleton";
import { UI_SPRING } from "@/components/ui/display/spring";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { type ActivityUsageFilter, activityUsageQuery } from "@/modules/activity/api/activity-usage.api";
import { UsageHeader } from "./usage-header";
import { UsageRow } from "./usage-row";

const PLACEHOLDERS = [0, 1, 2, 3, 4, 5];

interface UsageListProps {
  filter: ActivityUsageFilter;
}

export function UsageList({ filter }: UsageListProps) {
  const t = useT();
  const { data, error, isPending, isPlaceholderData, hasNextPage, isFetchingNextPage, fetchNextPage, refetch } =
    useInfiniteQuery({ ...activityUsageQuery(filter), placeholderData: keepPreviousData });

  if (isPending) {
    return (
      <div className="flex flex-col gap-1.5" aria-busy="true">
        {PLACEHOLDERS.map((item) => (
          <Skeleton key={item} className="h-11 rounded-lg bg-muted/60" />
        ))}
      </div>
    );
  }

  if (!data) return error && <RouteError error={error} reset={() => void refetch()} />;

  const rows = data.pages.flatMap((page) => page.items);

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={Activity01Icon}
        title={filter.query ? t("activity.usage.emptyFilteredTitle") : t("activity.usage.emptyTitle")}
        description={filter.query ? t("activity.usage.emptyFilteredDescription") : t("activity.usage.emptyDescription")}
      />
    );
  }

  return (
    <div className={cn("flex flex-col gap-2 transition-opacity duration-200", isPlaceholderData && "opacity-60")}>
      <section className="flex flex-col rounded-xl bg-muted/60 p-1 dark:bg-card">
        <UsageHeader groupBy={filter.groupBy} />
        <ul className="flex flex-col rounded-lg bg-background p-1 shadow-xs dark:bg-muted/40">
          <AnimatePresence initial={false}>
            {rows.map((usage) => (
              <m.li
                key={usage.id ?? "none"}
                layout
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ ...UI_SPRING, mass: 0.7 }}
                className="list-row-lazy overflow-hidden"
              >
                <UsageRow usage={usage} groupBy={filter.groupBy} />
              </m.li>
            ))}
          </AnimatePresence>
        </ul>
      </section>
      <p className="px-1 text-[12px] text-pretty text-muted-foreground sm:hidden">{t("activity.usage.tokensHint")}</p>
      <LoadMoreSentinel active={hasNextPage} busy={isFetchingNextPage} onReach={() => fetchNextPage()} />
    </div>
  );
}
