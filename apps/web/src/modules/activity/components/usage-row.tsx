import type { ActivityUsageGroup, ActivityUsageView } from "@runelay/shared";
import { m } from "motion/react";
import { UserAvatar } from "@/components/layout/user-avatar";
import { UI_SPRING } from "@/components/ui/display/spring";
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
    <m.tr
      layout
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ ...UI_SPRING, mass: 0.7 }}
      className={cn(
        USAGE_GRID,
        "list-row-lazy overflow-hidden rounded-lg px-3 py-2 text-[12px] text-muted-foreground tabular-nums transition-colors duration-200 hover:bg-muted/50",
      )}
    >
      <td className="col-span-2 flex min-h-6 min-w-0 items-center gap-2.5 sm:col-span-1">
        {groupBy === "agent" ? (
          <span className="flex size-4 shrink-0 items-center justify-center">
            <AgentChip name={label} seed={id ?? "none"} muted={name === null} hideName />
          </span>
        ) : (
          <UserAvatar name={label} seed={id ?? "none"} image={image} />
        )}
        <span className={cn("truncate text-[13px] font-medium", name !== null && "text-foreground")}>{label}</span>
      </td>
      <td className="flex items-baseline justify-end gap-1.5 whitespace-nowrap">
        {changePercent !== null && (
          <span className="text-[11px]">
            {changePercent > 0 && "+"}
            {formatPercent(changePercent / 100)}
          </span>
        )}
        <span className="text-right text-[13px] font-medium text-foreground sm:min-w-12">{formatNumber(calls)}</span>
        <span className="lowercase sm:hidden">{t("activity.usage.columns.calls")}</span>
      </td>
      <td className={cn("whitespace-nowrap sm:text-right", errorRate > 0 && "text-destructive")}>
        <span className="sm:hidden">{t("activity.usage.columns.errors")} </span>
        {formatPercent(errorRate)}
      </td>
      <td className="whitespace-nowrap sm:text-right">
        <span className="sm:hidden">{t("activity.usage.columns.tokens")} </span>
        {estimatedTokens === null ? "–" : formatCompact(estimatedTokens)}
      </td>
      <td className="text-right whitespace-nowrap">{lastUsedAt ? formatRelative(lastUsedAt) : "–"}</td>
    </m.tr>
  );
}
