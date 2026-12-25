import type { RoleView } from "@runelay/shared";
import { AnimatePresence, m } from "motion/react";
import { useId } from "react";
import { Button } from "@/components/ui/action/button";
import { SegmentedControl } from "@/components/ui/display/segmented-control";
import { Skeleton } from "@/components/ui/display/skeleton";
import { UI_SPRING } from "@/components/ui/display/spring";
import { Checkbox } from "@/components/ui/form/checkbox";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { FOLDER_ACCESS_ALWAYS } from "@/modules/memory/constants/memory-folder.constants";
import { RoleBadge } from "@/modules/teams/components/role-badge";
import { isDraftRole } from "@/modules/teams/hooks/use-role-actions";
import { roleLabel } from "@/modules/teams/utils/role-label";

type AccessMode = "team" | "roles";

interface MemoryFolderAccessControlProps {
  value: string[] | null;
  onChange: (value: string[] | null) => void;
  roles?: RoleView[];
  rolesFailed: boolean;
  onRetryRoles: () => void;
  ownRoleId?: string;
}

const PLACEHOLDERS = [0, 1, 2];

export function MemoryFolderAccessControl({
  value,
  onChange,
  roles,
  rolesFailed,
  onRetryRoles,
  ownRoleId,
}: MemoryFolderAccessControlProps) {
  const t = useT();
  const id = useId();
  const mode: AccessMode = value ? "roles" : "team";
  const rows = roles
    ?.filter((role) => !isDraftRole(role.id))
    .map((role) => {
      const always = FOLDER_ACCESS_ALWAYS.includes(role.id);
      const locked = always || role.id === ownRoleId;
      return {
        id: role.id,
        label: roleLabel(role.id, role.name, t),
        locked,
        note: always ? t("memory.folders.access.always") : t("memory.folders.access.ownRole"),
        checked: locked || Boolean(value?.includes(role.id)),
      };
    });
  const onlyManagers = rows?.every((row) => !row.checked || FOLDER_ACCESS_ALWAYS.includes(row.id));

  const changeMode = (next: AccessMode) => {
    if (next === mode) return;
    if (next === "team") {
      onChange(null);
      return;
    }
    onChange(ownRoleId && !FOLDER_ACCESS_ALWAYS.includes(ownRoleId) ? [ownRoleId] : []);
  };

  const toggleRole = (roleId: string, checked: boolean) => {
    const rest = (value ?? []).filter((current) => current !== roleId);
    onChange(checked ? [...rest, roleId] : rest);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium">{t("memory.folders.access.label")}</span>
      <SegmentedControl<AccessMode>
        label={t("memory.folders.access.label")}
        value={mode}
        onChange={changeMode}
        fullWidth
        options={[
          { value: "team", label: t("memory.folders.access.team") },
          { value: "roles", label: t("memory.folders.access.roles") },
        ]}
      />
      <AnimatePresence initial={false}>
        {value && (
          <m.div
            key="roles"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={UI_SPRING}
            className="overflow-hidden"
          >
            <div className="flex flex-col gap-2 pt-1">
              <div className="rounded-lg bg-muted/50 p-1">
                {rows && (
                  <ul className="flex max-h-56 flex-col overflow-y-auto overscroll-contain">
                    {rows.map(({ id: roleId, label, locked, note, checked }) => (
                      <li key={roleId}>
                        <label
                          htmlFor={`${id}-${roleId}`}
                          className={cn(
                            "flex min-h-11 items-center gap-3 rounded-md px-2 py-1.5 transition-colors duration-200 sm:min-h-9",
                            locked ? "cursor-default" : "cursor-pointer hover:bg-muted",
                          )}
                        >
                          <Checkbox
                            id={`${id}-${roleId}`}
                            checked={checked}
                            disabled={locked}
                            onCheckedChange={(next) => toggleRole(roleId, next)}
                            label={locked ? `${label}, ${note}` : label}
                          />
                          <span className="flex min-w-0 flex-1">
                            <RoleBadge role={roleId} label={label} />
                          </span>
                          {locked && <span className="shrink-0 text-xs text-muted-foreground">{note}</span>}
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                {!rows && rolesFailed && (
                  <div role="alert" className="flex flex-wrap items-center gap-2 px-2 py-1 text-[13px] text-pretty">
                    <span className="text-destructive">{t("memory.folders.access.rolesFailed")}</span>
                    <Button type="button" variant="ghost" size="sm" onClick={onRetryRoles}>
                      {t("memory.folders.access.retry")}
                    </Button>
                  </div>
                )}
                {!rows && !rolesFailed && (
                  <div className="flex flex-col gap-1" aria-busy="true">
                    {PLACEHOLDERS.map((item) => (
                      <Skeleton key={item} className="h-9 rounded-md bg-muted" />
                    ))}
                  </div>
                )}
              </div>
              <p aria-live="polite" className="px-1 text-xs text-pretty text-muted-foreground">
                {t(onlyManagers ? "memory.folders.access.onlyManagers" : "memory.folders.access.childrenHint")}
              </p>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
