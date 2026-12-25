import type { ActivityUsageGroup, ActivityUsageSort, ActivityUsageView, Page } from "@runelay/shared";
import { infiniteQueryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { USAGE_RANGES } from "@/modules/activity/constants/usage.constants";
import { searchOf } from "./activity-calls.api";

export interface ActivityUsageFilter {
  days: (typeof USAGE_RANGES)[number];
  groupBy: ActivityUsageGroup;
  sort: ActivityUsageSort;
  query?: string;
}

export const usageFilterOf = ({ days, groupBy, sort, query }: Partial<ActivityUsageFilter>): ActivityUsageFilter => ({
  days: days ?? 30,
  groupBy: groupBy ?? "agent",
  sort: sort ?? "calls",
  query,
});

export const activityUsageQuery = (filter: ActivityUsageFilter) =>
  infiniteQueryOptions({
    queryKey: ["activity", "usage", filter],
    queryFn: ({ pageParam }) => api.get<Page<ActivityUsageView>>(`/activity/usage?${searchOf(filter, pageParam)}`),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextCursor,
  });
