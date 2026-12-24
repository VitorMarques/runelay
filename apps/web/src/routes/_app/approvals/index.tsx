import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PageHeader } from "@/components/ui/display/page-header";
import { RouteError } from "@/components/ui/display/route-error";
import { SegmentedControl } from "@/components/ui/display/segmented-control";
import { useT } from "@/lib/i18n";
import { type RawSearch, searchEnum, searchValidator } from "@/lib/search-params";
import { approvalsQuery } from "@/modules/approvals/api/approvals.api";
import { ApprovalList, type ApprovalTab } from "@/modules/approvals/components/approval-list";
import { useCan } from "@/modules/teams/hooks/use-can";

const TABS = ["pending", "history"] as const;

const validateSearch = searchValidator((search: RawSearch) => ({ tab: searchEnum(TABS, search.tab) }));

export const Route = createFileRoute("/_app/approvals/")({
  validateSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps: { tab = "pending" } }) => {
    void context.queryClient.prefetchInfiniteQuery(approvalsQuery(tab));
  },
  errorComponent: RouteError,
  component: ApprovalsPage,
});

function ApprovalsPage() {
  const t = useT();
  const { tab = "pending" } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const canDecide = useCan("approvals.decide");

  const select = (next: ApprovalTab) =>
    navigate({ search: (prev) => ({ ...prev, tab: next === "pending" ? undefined : next }), replace: true });

  return (
    <section className="flex max-w-2xl flex-col gap-5">
      <PageHeader
        title={t("approvals.title")}
        description={canDecide ? t("approvals.description") : t("approvals.ownDescription")}
      />
      <SegmentedControl
        label={t("approvals.tabs.label")}
        value={tab}
        onChange={select}
        options={TABS.map((value) => ({ value, label: t(`approvals.tabs.${value}`) }))}
      />
      <ApprovalList tab={tab} />
    </section>
  );
}
