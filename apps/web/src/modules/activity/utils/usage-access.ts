import type { TeamPermission } from "@runelay/shared";
import type { ActivityUsageFilter } from "@/modules/activity/api/activity-usage.api";

export const usageAccessOf = (filter: ActivityUsageFilter, permissions: readonly TeamPermission[] = []) => {
  const canGroupByMember = permissions.includes("members.manage");
  const allowed: ActivityUsageFilter = canGroupByMember ? filter : { ...filter, groupBy: "agent" };
  return { canGroupByMember, allowed };
};
