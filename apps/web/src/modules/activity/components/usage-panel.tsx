import type { ActivityUsageFilter } from "@/modules/activity/api/activity-usage.api";
import { useCan } from "@/modules/teams/hooks/use-can";
import { UsageFilters } from "./usage-filters";
import { UsageList } from "./usage-list";

interface UsagePanelProps {
  filter: ActivityUsageFilter;
  onChange: (next: Partial<ActivityUsageFilter>) => void;
}

export function UsagePanel({ filter, onChange }: UsagePanelProps) {
  const canGroupByMember = useCan("members.manage");
  const allowed: ActivityUsageFilter = canGroupByMember ? filter : { ...filter, groupBy: "agent" };

  return (
    <div className="flex flex-col gap-5">
      <UsageFilters filter={allowed} canGroupByMember={canGroupByMember} onChange={onChange} />
      <UsageList key={allowed.groupBy} filter={allowed} onSort={(sort) => onChange({ sort })} />
    </div>
  );
}
