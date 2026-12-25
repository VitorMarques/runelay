import { UserAdd01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { INVITATION_LABEL_MAX, TEAM_ENTRY_STATUSES, type TeamEntryStatus } from "@runelay/shared";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/action/button";
import { ListSkeleton } from "@/components/ui/display/list-skeleton";
import { PageHeader } from "@/components/ui/display/page-header";
import { RouteError } from "@/components/ui/display/route-error";
import { SearchField } from "@/components/ui/form/search-field";
import { Select } from "@/components/ui/form/select";
import { useT } from "@/lib/i18n";
import { type RawSearch, searchEnum, searchString, searchValidator } from "@/lib/search-params";
import { meQuery } from "@/modules/auth/api/session.api";
import { rolesQuery, teamQuery } from "@/modules/teams/api/teams.api";
import { CreateInvitationDialog } from "@/modules/teams/components/create-invitation-dialog";
import { MemberTable } from "@/modules/teams/components/member-table";
import { useCan } from "@/modules/teams/hooks/use-can";

const validateSearch = searchValidator((search: RawSearch) => ({
  q: searchString(search.q)?.slice(0, INVITATION_LABEL_MAX),
  status: searchEnum(TEAM_ENTRY_STATUSES, search.status),
}));

export const Route = createFileRoute("/_app/members/")({
  validateSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context: { queryClient }, deps: { q = "", status = "all" } }) => {
    void queryClient.prefetchQuery(teamQuery({ query: q, status }));
    return Promise.all([queryClient.ensureQueryData(meQuery), queryClient.ensureQueryData(rolesQuery)]);
  },
  pendingComponent: ListSkeleton,
  errorComponent: RouteError,
  component: MembersPage,
});

function MembersPage() {
  const t = useT();
  const { q = "", status = "all" } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: me } = useSuspenseQuery(meQuery);
  const canInvite = useCan("members.invite");
  const [inviting, setInviting] = useState(false);
  const statuses = TEAM_ENTRY_STATUSES.map((value) => ({ value, label: t(`teams.members.status.${value}`) }));

  const filterBy = (next: { q?: string; status?: TeamEntryStatus }) =>
    navigate({ search: (prev) => ({ ...prev, ...next }), replace: true });

  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title={t("teams.members.title")}
        description={t("teams.members.description", { name: me.organization.name })}
        actions={
          canInvite && (
            <Button size="sm" onClick={() => setInviting(true)}>
              <HugeiconsIcon icon={UserAdd01Icon} strokeWidth={1.8} />
              {t("teams.members.invite")}
            </Button>
          )
        }
      />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <SearchField
          value={q}
          placeholder={t("teams.members.search")}
          onSearch={(value) => filterBy({ q: value || undefined })}
          className="sm:max-w-xs"
        />
        {canInvite && (
          <Select
            options={statuses}
            value={status}
            onChange={(value) => filterBy({ status: value === "all" ? undefined : value })}
            label={t("teams.members.statusLabel")}
            className="sm:w-44"
          />
        )}
      </div>
      <MemberTable me={me} filter={{ query: q, status }} />
      {canInvite && <CreateInvitationDialog open={inviting} onOpenChange={setInviting} />}
    </section>
  );
}
