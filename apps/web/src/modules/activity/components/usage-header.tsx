import { InformationCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ActivityUsageGroup, ActivityUsageSort } from "@runelay/shared";
import { Tooltip } from "@/components/ui/overlay/tooltip";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { USAGE_GRID } from "@/modules/activity/constants/usage.constants";
import { UsageSortHead } from "./usage-sort-head";

interface UsageHeaderProps {
  groupBy: ActivityUsageGroup;
  sort: ActivityUsageSort;
  onSort: (sort: ActivityUsageSort) => void;
}

export function UsageHeader({ groupBy, sort, onSort }: UsageHeaderProps) {
  const t = useT();
  const hint = t("activity.usage.tokensHint");

  return (
    <thead className="hidden sm:block">
      <tr className={cn(USAGE_GRID, "min-h-8 px-4 text-[12px] text-muted-foreground")}>
        <th scope="col" className="text-left font-medium">
          {t(`activity.usage.columns.${groupBy}`)}
        </th>
        <UsageSortHead column="calls" sort={sort} onSort={onSort} />
        <UsageSortHead column="errors" sort={sort} onSort={onSort} />
        <UsageSortHead
          column="tokens"
          sort={sort}
          onSort={onSort}
          hint={
            <Tooltip content={hint} openOnTap>
              <button
                type="button"
                aria-label={hint}
                className="relative z-10 flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
              >
                <HugeiconsIcon icon={InformationCircleIcon} size={14} strokeWidth={1.5} />
              </button>
            </Tooltip>
          }
        />
        <UsageSortHead column="lastUsed" sort={sort} onSort={onSort} />
      </tr>
    </thead>
  );
}
