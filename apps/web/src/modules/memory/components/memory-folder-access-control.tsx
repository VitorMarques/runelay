import type { RoleView } from "@runelay/shared";
import { AnimatePresence, m } from "motion/react";
import { AnimatedHeight } from "@/components/layout/animated-height";
import { Button } from "@/components/ui/action/button";
import { SegmentedControl } from "@/components/ui/display/segmented-control";
import { Skeleton } from "@/components/ui/display/skeleton";
import { UI_SPRING } from "@/components/ui/display/spring";
import { useT } from "@/lib/i18n";
import { FOLDER_ACCESS_ALWAYS } from "@/modules/memory/constants/memory-folder.constants";
import { isDraftRole } from "@/modules/teams/hooks/use-role-actions";
import { roleLabel } from "@/modules/teams/utils/role-label";
import { MemoryFolderRoleOption } from "./memory-folder-role-option";
import { MemoryFolderSetting } from "./memory-folder-setting";

type AccessMode = "team" | "roles";

interface MemoryFolderAccessControlProps {
  value: string[] | null;
  onChange: (value: string[] | null) => void;
  roles?: RoleView[];
  rolesFailed: boolean;
  onRetryRoles: () => void;
  ownRoleId?: string;
}

const PLACEHOLDERS = [0, 1];

export function MemoryFolderAccessControl({
  value,
  onChange,
  roles,
  rolesFailed,
  onRetryRoles,
  ownRoleId,
}: MemoryFolderAccessControlProps) {
  const t = useT();
  const mode: AccessMode = value ? "roles" : "team";
  const choices = roles?.filter((role) => !isDraftRole(role.id) && !FOLDER_ACCESS_ALWAYS.includes(role.id));
  const chosen = choices?.some((role) => role.id === ownRoleId || value?.includes(role.id));

  const hintKey = () => {
    if (!choices || chosen) return "memory.folders.access.alwaysHint";
    return choices.length ? "memory.folders.access.onlyManagers" : "memory.folders.access.noRoles";
  };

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
    <div className="flex flex-col">
      <MemoryFolderSetting label={t("memory.folders.access.label")}>
        <SegmentedControl<AccessMode>
          label={t("memory.folders.access.label")}
          value={mode}
          onChange={changeMode}
          options={[
            { value: "team", label: t("memory.folders.access.team") },
            { value: "roles", label: t("memory.folders.access.roles") },
          ]}
        />
      </MemoryFolderSetting>
      <AnimatePresence initial={false}>
        {value && (
          <m.div
            key="roles"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={UI_SPRING}
            className="-mx-1 overflow-hidden px-1"
          >
            <AnimatedHeight>
              <div className="flex flex-col gap-2 pt-2">
                {choices && choices.length > 0 && (
                  <ul className="flex flex-col">
                    {choices.map((role) => {
                      const own = role.id === ownRoleId;
                      return (
                        <li key={role.id}>
                          <MemoryFolderRoleOption
                            roleId={role.id}
                            label={roleLabel(role.id, role.name, t)}
                            checked={own || value.includes(role.id)}
                            lockedNote={own ? t("memory.folders.access.ownRole") : undefined}
                            onToggle={(checked) => toggleRole(role.id, checked)}
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
                {!choices && rolesFailed && (
                  <div role="alert" className="flex min-h-9 flex-wrap items-center justify-between gap-2 text-[13px]">
                    <span className="text-pretty text-destructive">{t("memory.folders.access.rolesFailed")}</span>
                    <Button type="button" variant="glass" size="sm" onClick={onRetryRoles}>
                      {t("memory.folders.access.retry")}
                    </Button>
                  </div>
                )}
                {!choices && !rolesFailed && (
                  <div className="flex flex-col" aria-busy="true">
                    {PLACEHOLDERS.map((item) => (
                      <div key={item} className="flex min-h-11 items-center justify-between sm:min-h-9">
                        <Skeleton className="h-6 w-24 rounded-full" />
                        <Skeleton className="size-[18px] rounded-[5px]" />
                      </div>
                    ))}
                  </div>
                )}
                <p aria-live="polite" className="text-xs text-pretty text-muted-foreground">
                  {t(hintKey())}
                </p>
              </div>
            </AnimatedHeight>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
