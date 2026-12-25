import { ACTIVITY_USAGE_GROUPS, ACTIVITY_USAGE_SORTS, type ActivityUsageSort } from "@runelay/shared";
import { SegmentedControl } from "@/components/ui/display/segmented-control";
import { SearchField } from "@/components/ui/form/search-field";
import { Select } from "@/components/ui/form/select";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ActivityUsageFilter } from "@/modules/activity/api/activity-usage.api";
import { USAGE_RANGES } from "@/modules/activity/constants/usage.constants";

interface UsageFiltersProps {
  filter: ActivityUsageFilter;
  canGroupByMember: boolean;
  onChange: (next: Partial<ActivityUsageFilter>) => void;
}

const SURFACE = "rounded-lg bg-foreground/5 hover:bg-foreground/8 dark:bg-foreground/5 dark:hover:bg-foreground/8";

const SEARCH_INPUT =
  "[&_input]:rounded-lg md:[&_input]:text-[13px] [&_input]:bg-foreground/5 [&_input]:hover:bg-foreground/8 dark:[&_input]:bg-foreground/5 dark:[&_input]:hover:bg-foreground/8";

export function UsageFilters({ filter, canGroupByMember, onChange }: UsageFiltersProps) {
  const t = useT();

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      {canGroupByMember && (
        <SegmentedControl
          label={t("activity.usage.groupBy")}
          value={filter.groupBy}
          onChange={(groupBy) => onChange({ groupBy, query: undefined })}
          options={ACTIVITY_USAGE_GROUPS.map((value) => ({ value, label: t(`activity.usage.groups.${value}`) }))}
          fullWidth
          className="sm:w-fit sm:shrink-0"
        />
      )}
      <SearchField
        key={filter.groupBy}
        value={filter.query ?? ""}
        placeholder={t(`activity.usage.search.${filter.groupBy}`)}
        onSearch={(query) => onChange({ query: query || undefined })}
        className={cn("min-w-0 sm:max-w-60", canGroupByMember ? "sm:ml-auto" : "sm:mr-auto", SEARCH_INPUT)}
      />
      <div className="flex items-center gap-2 sm:shrink-0">
        <SegmentedControl<string>
          label={t("activity.usage.period")}
          value={String(filter.days)}
          onChange={(value) => onChange({ days: USAGE_RANGES.find((days) => String(days) === value) })}
          options={USAGE_RANGES.map((days) => ({
            value: String(days),
            label: t("activity.usage.days", { count: days }),
          }))}
          fullWidth
          className="min-w-0 flex-1 sm:w-fit sm:flex-none"
        />
        <Select<ActivityUsageSort>
          label={t("activity.usage.sort")}
          value={filter.sort}
          onChange={(sort) => onChange({ sort })}
          options={ACTIVITY_USAGE_SORTS.map((value) => ({ value, label: t(`activity.usage.sorts.${value}`) }))}
          align="end"
          className={cn("h-11 w-36 shrink-0 text-[13px] font-medium sm:hidden", SURFACE)}
        />
      </div>
    </div>
  );
}
