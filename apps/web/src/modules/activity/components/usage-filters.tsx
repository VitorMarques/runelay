import { ACTIVITY_USAGE_GROUPS, ACTIVITY_USAGE_SORTS, type ActivityUsageSort } from "@runelay/shared";
import { SegmentedControl } from "@/components/ui/display/segmented-control";
import { SearchField } from "@/components/ui/form/search-field";
import { Select } from "@/components/ui/form/select";
import { useT } from "@/lib/i18n";
import type { ActivityUsageFilter } from "@/modules/activity/api/activity-usage.api";
import { USAGE_RANGES } from "@/modules/activity/constants/usage.constants";

interface UsageFiltersProps {
  filter: ActivityUsageFilter;
  canGroupByMember: boolean;
  onChange: (next: Partial<ActivityUsageFilter>) => void;
}

const SEARCH_INPUT = "[&_input]:bg-muted/60 dark:[&_input]:bg-card";

export function UsageFilters({ filter, canGroupByMember, onChange }: UsageFiltersProps) {
  const t = useT();

  return (
    <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
      <div className="flex flex-wrap items-center gap-2">
        {canGroupByMember && (
          <SegmentedControl
            label={t("activity.usage.groupBy")}
            value={filter.groupBy}
            onChange={(groupBy) => onChange({ groupBy, query: undefined })}
            options={ACTIVITY_USAGE_GROUPS.map((value) => ({ value, label: t(`activity.usage.groups.${value}`) }))}
          />
        )}
        <SegmentedControl<string>
          label={t("activity.usage.period")}
          value={String(filter.days)}
          onChange={(value) => onChange({ days: USAGE_RANGES.find((days) => String(days) === value) })}
          options={USAGE_RANGES.map((days) => ({
            value: String(days),
            label: t("activity.usage.days", { count: days }),
          }))}
        />
        <Select<ActivityUsageSort>
          label={t("activity.usage.sort")}
          value={filter.sort}
          onChange={(sort) => onChange({ sort })}
          options={ACTIVITY_USAGE_SORTS.map((value) => ({ value, label: t(`activity.usage.sorts.${value}`) }))}
          className="h-11 w-44 sm:h-9"
        />
      </div>
      <SearchField
        key={filter.groupBy}
        value={filter.query ?? ""}
        placeholder={t(`activity.usage.search.${filter.groupBy}`)}
        onSearch={(query) => onChange({ query: query || undefined })}
        className={`lg:ml-auto lg:max-w-64 ${SEARCH_INPUT}`}
      />
    </div>
  );
}
