import { InformationCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ActivityUsageGroup } from "@runelay/shared";
import { Tooltip } from "@/components/ui/overlay/tooltip";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { USAGE_GRID } from "@/modules/activity/constants/usage.constants";

interface UsageHeaderProps {
  groupBy: ActivityUsageGroup;
}

export function UsageHeader({ groupBy }: UsageHeaderProps) {
  const t = useT();
  const hint = t("activity.usage.tokensHint");

  return (
    <header className={cn(USAGE_GRID, "hidden min-h-8 px-4 text-[12px] font-medium text-muted-foreground sm:grid")}>
      <span>{t(`activity.usage.columns.${groupBy}`)}</span>
      <span className="text-right">{t("activity.usage.columns.calls")}</span>
      <span className="text-right">{t("activity.usage.columns.errors")}</span>
      <span className="flex items-center justify-end gap-1">
        {t("activity.usage.columns.tokens")}
        <Tooltip content={hint} openOnTap>
          <button
            type="button"
            aria-label={hint}
            className="flex size-4 shrink-0 items-center justify-center rounded-full transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            <HugeiconsIcon icon={InformationCircleIcon} size={14} strokeWidth={1.5} />
          </button>
        </Tooltip>
      </span>
      <span className="text-right">{t("activity.usage.columns.lastUsed")}</span>
    </header>
  );
}
