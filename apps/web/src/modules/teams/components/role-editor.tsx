import { Copy01Icon, SquareLock02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ROLE_NAME_MAX,
  type RoleColor,
  type RoleIcon,
  type RoleView,
  TEAM_PERMISSION_GROUPS,
  TEAM_PERMISSIONS,
  type TeamPermission,
} from "@runelay/shared";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { type KeyboardEvent, useState } from "react";
import { Button } from "@/components/ui/action/button";
import { AnimatedCount } from "@/components/ui/display/animated-count";
import { UI_REDUCED_MOTION, UI_SPRING } from "@/components/ui/display/spring";
import { useT } from "@/lib/i18n";
import { CROSSFADE } from "@/lib/motion";
import { roleLabel } from "@/modules/teams/utils/role-label";
import { PermissionGroup } from "./permission-group";
import { RoleAppearancePicker } from "./role-appearance-picker";

export interface RoleForm {
  name: string;
  icon: RoleIcon;
  color: RoleColor;
  permissions: TeamPermission[];
}

interface RoleEditorProps {
  role: RoleView;
  draft: boolean;
  editable: boolean;
  canDuplicate: boolean;
  collapsed: ReadonlySet<string>;
  focusName: boolean;
  onCollapsedChange: (collapsed: ReadonlySet<string>) => void;
  onNameFocused: () => void;
  onSave: (form: RoleForm) => void;
  onDuplicate: () => void;
  onDiscardDraft: () => void;
}

const formOf = ({ id, name, icon, color, permissions }: RoleView): RoleForm => ({
  name: roleLabel(id, name),
  icon,
  color,
  permissions,
});

const samePermissions = (left: readonly TeamPermission[], right: readonly TeamPermission[]) =>
  left.length === right.length && left.every((permission) => right.includes(permission));

const focusNode = (node: HTMLInputElement | null) => node?.focus();

export function RoleEditor({
  role,
  draft,
  editable,
  canDuplicate,
  collapsed,
  focusName,
  onCollapsedChange,
  onNameFocused,
  onSave,
  onDuplicate,
  onDiscardDraft,
}: RoleEditorProps) {
  const t = useT();
  const still = useReducedMotion();
  const [form, setForm] = useState(() => formOf(role));
  const name = form.name.trim();
  const dirty =
    draft ||
    name !== role.name ||
    form.icon !== role.icon ||
    form.color !== role.color ||
    !samePermissions(form.permissions, role.permissions);
  const canSave = editable && dirty && name.length > 0;
  const allCollapsed = TEAM_PERMISSION_GROUPS.every((group) => collapsed.has(group.id));

  const toggle = (permissions: readonly TeamPermission[], checked: boolean) =>
    setForm({
      ...form,
      permissions: TEAM_PERMISSIONS.filter((permission) =>
        permissions.includes(permission) ? checked : form.permissions.includes(permission),
      ),
    });

  const collapse = (id: string, next: boolean) => {
    const updated = new Set(collapsed);
    if (next) updated.add(id);
    else updated.delete(id);
    onCollapsedChange(updated);
  };

  const save = () => {
    if (canSave) onSave({ ...form, name });
  };

  const discard = () => {
    if (draft) onDiscardDraft();
    else setForm(formOf(role));
  };

  const handleNameKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      save();
    }
    if (event.key === "Escape" && dirty) {
      event.preventDefault();
      discard();
    }
  };

  return (
    <div className="flex flex-col">
      <header className="flex items-start gap-3.5 p-4 sm:p-5">
        <RoleAppearancePicker
          icon={form.icon}
          color={form.color}
          editable={editable}
          onChange={(next) => setForm({ ...form, ...next })}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5">
          {editable ? (
            <input
              ref={focusName ? focusNode : undefined}
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              onKeyDown={handleNameKey}
              onFocus={onNameFocused}
              placeholder={t("teams.rolesPage.namePlaceholder")}
              aria-label={t("teams.rolesPage.nameLabel")}
              maxLength={ROLE_NAME_MAX}
              autoComplete="off"
              data-1p-ignore
              spellCheck={false}
              className="-mx-2 h-8 w-full min-w-0 rounded-md bg-transparent px-2 text-base font-semibold tracking-[-0.01em] outline-none transition-colors duration-150 placeholder:text-muted-foreground hover:bg-foreground/[0.04] focus:bg-foreground/[0.06]"
            />
          ) : (
            <h2 className="flex h-8 items-center truncate text-base font-semibold tracking-[-0.01em]">{form.name}</h2>
          )}
          {role.builtIn ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <HugeiconsIcon icon={SquareLock02Icon} size={12} strokeWidth={1.8} className="shrink-0" aria-hidden />
              {t("teams.rolesPage.systemHint")}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">{t.plural("teams.rolesPage.members", role.memberCount)}</p>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="hidden sm:inline-flex"
          onClick={() =>
            onCollapsedChange(new Set(allCollapsed ? [] : TEAM_PERMISSION_GROUPS.map((group) => group.id)))
          }
        >
          {t(allCollapsed ? "teams.rolesPage.expandAll" : "teams.rolesPage.collapseAll")}
        </Button>
      </header>
      <div className="flex flex-col gap-2 px-3 pb-4 sm:px-5">
        {TEAM_PERMISSION_GROUPS.map((group) => (
          <PermissionGroup
            key={group.id}
            group={group}
            value={form.permissions}
            readOnly={!editable}
            collapsed={collapsed.has(group.id)}
            onToggle={toggle}
            onCollapsedChange={(next) => collapse(group.id, next)}
          />
        ))}
      </div>
      <footer className="sticky bottom-0 z-10 flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 rounded-b-2xl bg-muted/70 px-4 py-2.5 backdrop-blur-md sm:px-5">
        <p className="flex flex-1 items-center gap-1 text-[13px] text-muted-foreground">
          <AnimatedCount value={form.permissions.length} className="font-semibold text-foreground" />
          {t.plural("teams.rolesPage.selected", form.permissions.length)}
        </p>
        {role.builtIn ? (
          canDuplicate ? (
            <Button size="sm" onClick={onDuplicate}>
              <HugeiconsIcon icon={Copy01Icon} strokeWidth={1.8} />
              {t("teams.rolesPage.duplicate")}
            </Button>
          ) : null
        ) : editable ? (
          <div className="flex items-center gap-2">
            <AnimatePresence initial={false} mode="popLayout">
              {dirty && (
                <m.div
                  key="discard"
                  initial={{ opacity: 0, x: 6 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 6 }}
                  transition={still ? UI_REDUCED_MOTION : CROSSFADE}
                >
                  <Button variant="ghost" size="sm" onClick={discard}>
                    {t("teams.rolesPage.discard")}
                  </Button>
                </m.div>
              )}
            </AnimatePresence>
            <m.div layout={!still} transition={UI_SPRING}>
              <Button size="sm" disabled={!canSave} onClick={save}>
                {t("teams.rolesPage.save")}
              </Button>
            </m.div>
          </div>
        ) : null}
      </footer>
    </div>
  );
}
