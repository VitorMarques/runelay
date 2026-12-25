import { Add01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { RoleView } from "@runelay/shared";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { UI_REDUCED_MOTION, UI_SPRING } from "@/components/ui/display/spring";
import { useT } from "@/lib/i18n";
import { roleKey } from "@/modules/teams/hooks/use-role-actions";
import { RoleRow } from "./role-row";

interface RoleListProps {
  roles: RoleView[];
  selectedKey: string;
  editable: boolean;
  canManage: boolean;
  onSelect: (role: RoleView) => void;
  onDuplicate: (role: RoleView) => void;
  onEdit: (role: RoleView) => void;
  onCreate: () => void;
}

export function RoleList({
  roles,
  selectedKey,
  editable,
  canManage,
  onSelect,
  onDuplicate,
  onEdit,
  onCreate,
}: RoleListProps) {
  const t = useT();
  const still = useReducedMotion();
  const transition = still ? UI_REDUCED_MOTION : UI_SPRING;

  return (
    <div className="flex min-w-0 flex-col gap-1 overflow-x-hidden p-1">
      <ul className="relative flex min-w-0 flex-col gap-0.5">
        <AnimatePresence initial={false} mode="popLayout">
          {roles.map((role) => {
            const key = roleKey(role.id);
            return (
              <m.li
                key={key}
                layout={still ? false : "position"}
                initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={still ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                transition={transition}
              >
                <RoleRow
                  role={role}
                  selected={key === selectedKey}
                  editable={editable}
                  canDelete={canManage}
                  onSelect={() => onSelect(role)}
                  onDuplicate={() => onDuplicate(role)}
                  onEdit={() => onEdit(role)}
                />
              </m.li>
            );
          })}
        </AnimatePresence>
      </ul>
      {editable && (
        <button
          type="button"
          onClick={onCreate}
          className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-[13px] font-medium text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-inset"
        >
          <span className="flex size-8 items-center justify-center">
            <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={1.8} aria-hidden />
          </span>
          {t("teams.rolesPage.create")}
        </button>
      )}
    </div>
  );
}
