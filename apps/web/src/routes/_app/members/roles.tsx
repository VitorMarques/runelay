import type { RoleView } from "@runelay/shared";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { useState } from "react";
import { PageHeader } from "@/components/ui/display/page-header";
import { RouteError } from "@/components/ui/display/route-error";
import { UI_REDUCED_MOTION, UI_SPRING } from "@/components/ui/display/spring";
import { useT } from "@/lib/i18n";
import { CROSSFADE } from "@/lib/motion";
import { type RawSearch, searchString, searchValidator } from "@/lib/search-params";
import { meQuery } from "@/modules/auth/api/session.api";
import { rolesQuery } from "@/modules/teams/api/teams.api";
import { RoleEditor, type RoleForm } from "@/modules/teams/components/role-editor";
import { RoleList } from "@/modules/teams/components/role-list";
import { RolesSkeleton } from "@/modules/teams/components/roles-skeleton";
import { useCan } from "@/modules/teams/hooks/use-can";
import { NEW_ROLE, NEW_ROLE_ID, newDraftId, roleKey, useSaveRole } from "@/modules/teams/hooks/use-role-actions";
import { copyRoleName } from "@/modules/teams/utils/role-label";

const validateSearch = searchValidator((search: RawSearch) => ({ role: searchString(search.role) }));

export const Route = createFileRoute("/_app/members/roles")({
  validateSearch,
  loader: ({ context: { queryClient } }) =>
    Promise.all([queryClient.ensureQueryData(meQuery), queryClient.ensureQueryData(rolesQuery)]),
  pendingComponent: RolesSkeleton,
  errorComponent: RouteError,
  component: RolesPage,
});

const NO_COLLAPSED: ReadonlySet<string> = new Set();

function RolesPage() {
  const t = useT();
  const still = useReducedMotion();
  const { role: selectedId } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: roles } = useSuspenseQuery(rolesQuery);
  const canManage = useCan("roles.manage");
  const save = useSaveRole();
  const [collapsed, setCollapsed] = useState(NO_COLLAPSED);
  const [focusName, setFocusName] = useState(false);
  const drafting = canManage && selectedId === NEW_ROLE_ID;
  const selected = drafting
    ? NEW_ROLE
    : (roles.find((role) => role.id === selectedId || roleKey(role.id) === selectedId) ?? roles[0] ?? NEW_ROLE);
  const selectedKey = roleKey(selected.id);
  const listed = drafting ? [...roles, NEW_ROLE] : roles;

  const select = (id: string, replace = false) => navigate({ search: (prev) => ({ ...prev, role: id }), replace });

  const persist = (form: RoleForm, replace: boolean) => {
    const draftId = newDraftId();
    save.mutate({ id: null, draftId, ...form }, { onSuccess: (created) => select(created.id, true) });
    select(draftId, replace);
  };

  const duplicate = (role: RoleView) =>
    persist(
      { name: copyRoleName(role, roles, t), icon: role.icon, color: role.color, permissions: role.permissions },
      false,
    );

  const edit = (role: RoleView) => {
    setFocusName(true);
    select(role.id);
  };

  const saveSelected = (form: RoleForm) => {
    if (drafting) persist(form, true);
    else save.mutate({ id: selected.id, ...form });
  };

  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title={t("teams.rolesPage.title")}
        description={t("teams.rolesPage.description", { name: me.organization.name })}
      />
      <div className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
        <div className="-m-1 min-w-0 lg:sticky lg:top-3">
          <RoleList
            roles={listed}
            selectedKey={selectedKey}
            editable={canManage}
            canManage={canManage}
            onSelect={(role) => select(role.id)}
            onDuplicate={duplicate}
            onEdit={edit}
            onCreate={() => select(NEW_ROLE_ID)}
          />
        </div>
        <div className="relative rounded-2xl bg-card shadow-xs">
          <AnimatePresence mode="wait" initial={false}>
            <m.div
              key={selectedKey}
              initial={still ? { opacity: 0 } : { opacity: 0, y: 6, filter: "blur(2px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={still ? { opacity: 0 } : { opacity: 0, y: -4, filter: "blur(2px)", transition: CROSSFADE }}
              transition={still ? UI_REDUCED_MOTION : { ...UI_SPRING, opacity: CROSSFADE, filter: CROSSFADE }}
            >
              <RoleEditor
                role={selected}
                draft={drafting}
                editable={canManage && !selected.builtIn}
                canDuplicate={canManage}
                collapsed={collapsed}
                focusName={focusName}
                onCollapsedChange={setCollapsed}
                onNameFocused={() => setFocusName(false)}
                onSave={saveSelected}
                onDuplicate={() => duplicate(selected)}
                onDiscardDraft={() => select(roles[0]?.id ?? "", true)}
              />
            </m.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
