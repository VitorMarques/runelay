import { Copy01Icon, Delete02Icon, PencilEdit02Icon, SquareLock02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { RoleView } from "@runelay/shared";
import { m, useReducedMotion } from "motion/react";
import { UI_REDUCED_MOTION, UI_SPRING } from "@/components/ui/display/spring";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { ROLE_ICON_GLYPH, ROLE_TEXT_CLASS } from "@/modules/teams/constants/role-appearance.constants";
import { ROW_ACTIONS, ROW_HOVER } from "@/modules/teams/constants/teams.constants";
import { isDraftRole, NEW_ROLE_ID, useDeleteRole } from "@/modules/teams/hooks/use-role-actions";
import { roleLabel } from "@/modules/teams/utils/role-label";
import { MoreMenu, type MoreMenuItem } from "./more-menu";

interface RoleRowProps {
  role: RoleView;
  selected: boolean;
  editable: boolean;
  canDelete: boolean;
  onSelect: () => void;
  onDuplicate: () => void;
  onEdit: () => void;
}

export function RoleRow({ role, selected, editable, canDelete, onSelect, onDuplicate, onEdit }: RoleRowProps) {
  const t = useT();
  const still = useReducedMotion();
  const remove = useDeleteRole();
  const fresh = role.id === NEW_ROLE_ID;
  const name = fresh ? t("teams.rolesPage.create") : roleLabel(role.id, role.name, t);
  const items: MoreMenuItem[] = [];
  if (editable)
    items.push({ id: "duplicate", label: t("teams.rolesPage.duplicate"), icon: Copy01Icon, onSelect: onDuplicate });
  if (editable && !role.builtIn)
    items.push({ id: "edit", label: t("teams.rolesPage.edit"), icon: PencilEdit02Icon, onSelect: onEdit });
  if (canDelete && !role.builtIn)
    items.push({
      id: "delete",
      label: t("teams.rolesPage.delete"),
      icon: Delete02Icon,
      destructive: true,
      confirm: {
        title: t("teams.rolesPage.deleteTitle", { name }),
        description: t("teams.rolesPage.deleteDescription"),
        confirmLabel: t("teams.rolesPage.delete"),
        onConfirm: () => remove.mutate(role),
      },
    });

  return (
    <div className={cn("group relative flex min-w-0 items-center rounded-xl", !selected && ROW_HOVER)}>
      {selected && (
        <m.span
          layoutId="role-list-active"
          transition={still ? UI_REDUCED_MOTION : UI_SPRING}
          className="absolute inset-0 rounded-xl bg-foreground/[0.07]"
        />
      )}
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected || undefined}
        aria-label={name}
        className="absolute inset-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-inset"
      />
      <div
        className={cn(
          "pointer-events-none relative flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-3",
          items.length > 0 ? "pr-1" : "pr-3",
        )}
      >
        <span className={cn("flex size-8 shrink-0 items-center justify-center", ROLE_TEXT_CLASS[role.color])}>
          <HugeiconsIcon icon={ROLE_ICON_GLYPH[role.icon]} size={18} strokeWidth={1.7} aria-hidden />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className={cn("truncate text-[13px] font-medium", fresh && !role.name && "text-muted-foreground")}>
              {name}
            </span>
            {role.builtIn && (
              <HugeiconsIcon
                icon={SquareLock02Icon}
                size={12}
                strokeWidth={1.8}
                className="shrink-0 text-muted-foreground"
                aria-label={t("teams.rolesPage.builtInHint")}
              />
            )}
            {role.isDefault && (
              <span className="shrink-0 rounded-full bg-foreground/[0.06] px-1.5 py-px text-[10.5px] font-medium text-muted-foreground">
                {t("teams.rolesPage.defaultTag")}
              </span>
            )}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {t.plural("teams.rolesPage.permissionCount", role.permissions.length)} ·{" "}
            {t.plural("teams.rolesPage.members", role.memberCount)}
          </span>
        </span>
      </div>
      {items.length > 0 && (
        <div className={cn("relative shrink-0 pr-1.5", !selected && ROW_ACTIONS)}>
          <MoreMenu label={t("teams.rolesPage.actions", { name })} items={items} disabled={isDraftRole(role.id)} />
        </div>
      )}
    </div>
  );
}
