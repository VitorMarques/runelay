import { ACTIVITY_USAGE_GROUPS, ACTIVITY_USAGE_SORTS } from "@runelay/shared";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { RouteError } from "@/components/ui/display/route-error";
import { SegmentedControl } from "@/components/ui/display/segmented-control";
import { useT } from "@/lib/i18n";
import { type RawSearch, searchEnum, searchString, searchValidator } from "@/lib/search-params";
import { type ActivityCallsFilter, activityCallsQuery } from "@/modules/activity/api/activity-calls.api";
import { type ActivityUsageFilter, activityUsageQuery, usageFilterOf } from "@/modules/activity/api/activity-usage.api";
import { ActivityFilters } from "@/modules/activity/components/activity-filters";
import { ActivityList } from "@/modules/activity/components/activity-list";
import { ActivityStats, STATS_RANGE_DAYS } from "@/modules/activity/components/activity-stats";
import { ActivityStatsSkeleton } from "@/modules/activity/components/activity-stats-skeleton";
import { UsagePanel } from "@/modules/activity/components/usage-panel";
import { USAGE_RANGES } from "@/modules/activity/constants/usage.constants";
import { usageAccessOf } from "@/modules/activity/utils/usage-access";
import { apiKeysQuery } from "@/modules/api-keys/api/api-keys.api";
import { meQuery } from "@/modules/auth/api/session.api";
import { activitySummaryQuery } from "@/modules/overview/api/activity.api";

const TABS = ["calls", "usage"] as const;

const validateSearch = searchValidator((search: RawSearch) => ({
  tab: searchEnum(TABS, search.tab),
  keyId: searchString(search.keyId),
  source: searchString(search.source),
  status: searchEnum(["ok", "error"], search.status),
  query: searchString(search.query),
  days: USAGE_RANGES.find((days) => days === Number(search.days)),
  groupBy: searchEnum(ACTIVITY_USAGE_GROUPS, search.groupBy),
  sort: searchEnum(ACTIVITY_USAGE_SORTS, search.sort),
}));

const callsFilterOf = ({ keyId, source, status, query }: ActivityCallsFilter): ActivityCallsFilter => ({
  keyId,
  source,
  status,
  query,
});

export const Route = createFileRoute("/_app/activity")({
  validateSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) => {
    if (deps.tab === "usage") {
      const me = context.queryClient.getQueryData(meQuery.queryKey);
      const { allowed } = usageAccessOf(usageFilterOf(deps), me?.organization.permissions);
      void context.queryClient.prefetchInfiniteQuery(activityUsageQuery(allowed));
      return;
    }
    void context.queryClient.prefetchInfiniteQuery(activityCallsQuery(callsFilterOf(deps)));
    return Promise.all([
      context.queryClient.ensureQueryData(activitySummaryQuery(STATS_RANGE_DAYS)),
      context.queryClient.ensureQueryData(apiKeysQuery),
    ]);
  },
  pendingComponent: ActivityStatsSkeleton,
  errorComponent: RouteError,
  component: ActivityPage,
});

function ActivityPage() {
  const t = useT();
  const search = Route.useSearch();
  const tab = search.tab ?? "calls";
  const filter = callsFilterOf(search);
  const navigate = useNavigate({ from: Route.fullPath });
  const filtered = Object.values(filter).some(Boolean);

  const change = (next: Partial<ActivityCallsFilter & ActivityUsageFilter>) =>
    navigate({ search: (prev) => ({ ...prev, ...next }), replace: true });

  return (
    <section className="flex flex-col gap-5">
      <header className="grid gap-x-3 gap-y-0.5 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="text-lg font-semibold">{t("activity.title")}</h1>
          {tab === "calls" && (
            <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-success/10 px-2 py-0.5 text-[12px] font-medium text-success">
              <span className="relative flex size-1.5">
                <span className="absolute inset-0 animate-ping rounded-full bg-success opacity-60" />
                <span className="relative size-1.5 rounded-full bg-success" />
              </span>
              {t("activity.live")}
            </span>
          )}
        </div>
        <p className="text-[13px] text-pretty text-muted-foreground">
          {t(tab === "usage" ? "activity.usage.description" : "activity.description")}
        </p>
        <SegmentedControl
          label={t("activity.view.label")}
          value={tab}
          onChange={(next) => navigate({ search: { tab: next === "calls" ? undefined : next }, replace: true })}
          options={TABS.map((value) => ({ value, label: t(`activity.view.${value}`) }))}
          fullWidth
          className="mt-3 sm:-my-1 sm:w-fit sm:self-center sm:[grid-area:1/2]"
        />
      </header>
      {tab === "usage" ? (
        <UsagePanel filter={usageFilterOf(search)} onChange={change} />
      ) : (
        <div className="flex flex-col gap-5">
          <ActivityStats />
          <ActivityFilters filter={filter} onChange={change} />
          <ActivityList filter={filter} filtered={filtered} />
        </div>
      )}
    </section>
  );
}
