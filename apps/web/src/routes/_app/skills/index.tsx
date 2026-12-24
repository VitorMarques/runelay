import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { HideNamesToggle } from "@/components/ui/action/hide-names-toggle";
import { PageHeader } from "@/components/ui/display/page-header";
import { SearchField } from "@/components/ui/form/search-field";
import { useT } from "@/lib/i18n";
import { type RawSearch, searchEnum, searchString, searchValidator } from "@/lib/search-params";
import { skillsQuery } from "@/modules/skills/api/skills.api";
import { AddSkillDialog } from "@/modules/skills/components/add-skill-dialog";
import { SkillList } from "@/modules/skills/components/skill-list";
import { SkillsTotal } from "@/modules/skills/components/skills-total";
import { VisibilityFilter } from "@/modules/teams/components/visibility-filter";
import { VISIBILITY_VALUES } from "@/modules/teams/constants/teams.constants";
import { useCan } from "@/modules/teams/hooks/use-can";

const validateSearch = searchValidator((search: RawSearch) => ({
  query: searchString(search.query),
  visibility: searchEnum(VISIBILITY_VALUES, search.visibility),
}));

export const Route = createFileRoute("/_app/skills/")({
  validateSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps: { query = "", visibility } }) => {
    void context.queryClient.prefetchInfiniteQuery(skillsQuery(query, visibility));
  },
  component: SkillsPage,
});

function SkillsPage() {
  const t = useT();
  const { query = "", visibility } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const canWrite = useCan("skills.write");

  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title={t("skills.page.title")}
        description={<SkillsTotal query={query} visibility={visibility} />}
        actions={
          <>
            <HideNamesToggle />
            {canWrite && <AddSkillDialog />}
          </>
        }
      />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <SearchField
          value={query}
          placeholder={t("skills.page.search")}
          onSearch={(value) => navigate({ search: (prev) => ({ ...prev, query: value || undefined }), replace: true })}
          className="sm:max-w-sm"
        />
        <VisibilityFilter
          value={visibility}
          onChange={(next) => navigate({ search: (prev) => ({ ...prev, visibility: next }), replace: true })}
        />
      </div>
      <SkillList query={query} visibility={visibility} />
    </section>
  );
}
