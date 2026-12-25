import type { ActivityUsageGroup, ActivityUsageView } from "@runelay/shared";
import { UserAvatar } from "@/components/layout/user-avatar";
import { formatCompact, formatNumber, formatPercent, formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { USAGE_GRID } from "@/modules/activity/constants/usage.constants";
import { AgentChip } from "./agent-chip";

interface UsageRowProps {
  usage: ActivityUsageView;
  groupBy: ActivityUsageGroup;
}

export function UsageRow({ usage, groupBy }: UsageRowProps) {
  const t = useT();
  const { id, name, image, calls, errorRate, changePercent, estimatedTokens, lastUsedAt } = usage;
  const unassigned = groupBy === "agent" ? t("activity.filters.noAgent") : t("activity.usage.noUser");
  const label = id === null ? unassigned : (name ?? t(`activity.usage.removed.${groupBy}`));

  return (
    <div
      className={cn(
        USAGE_GRID,
        "rounded-lg px-3 py-2.5 text-[12px] text-muted-foreground tabular-nums transition-colors duration-200 hover:bg-muted/50",
      )}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        {groupBy === "agent" ? (
          <AgentChip name={label} seed={id ?? "none"} muted={name === null} hideName />
        ) : (
          <UserAvatar name={label} seed={id ?? "none"} image={image} />
        )}
        <span className={cn("truncate text-[13px] font-medium", name !== null && "text-foreground")}>{label}</span>
      </span>
      <span className="flex items-baseline justify-end gap-1.5">
        {changePercent !== null && (
          <span className="text-[11px]">
            {changePercent > 0 && "+"}
            {formatPercent(changePercent / 100)}
          </span>
        )}
        <span className="text-[13px] font-medium text-foreground">{formatNumber(calls)}</span>
        <span className="sm:hidden">{t("activity.usage.columns.calls")}</span>
      </span>
      <span className="col-span-2 flex flex-wrap gap-x-3 sm:contents">
        <span className={cn("sm:text-right", errorRate > 0 && "text-destructive")}>
          <span className="sm:hidden">{t("activity.usage.columns.errors")} </span>
          {formatPercent(errorRate)}
        </span>
        <span className="sm:text-right">
          <span className="sm:hidden">{t("activity.usage.columns.tokens")} </span>
          {estimatedTokens === null ? "–" : formatCompact(estimatedTokens)}
        </span>
        <span className="sm:text-right">{lastUsedAt ? formatRelative(lastUsedAt) : "–"}</span>
      </span>
    </div>
  );
}
