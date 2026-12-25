import { Alert02Icon, ArrowDown01Icon, InformationCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { SENSITIVE_PERMISSIONS, type TEAM_PERMISSION_GROUPS, type TeamPermission } from "@runelay/shared";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { useId } from "react";
import { AnimatedHeight } from "@/components/layout/animated-height";
import { Button } from "@/components/ui/action/button";
import { UI_REDUCED_MOTION, UI_SPRING } from "@/components/ui/display/spring";
import { Checkbox } from "@/components/ui/form/checkbox";
import { Tooltip } from "@/components/ui/overlay/tooltip";
import { useT } from "@/lib/i18n";
import { CROSSFADE } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface PermissionGroupProps {
  group: (typeof TEAM_PERMISSION_GROUPS)[number];
  value: readonly TeamPermission[];
  readOnly: boolean;
  collapsed: boolean;
  onToggle: (permissions: readonly TeamPermission[], checked: boolean) => void;
  onCollapsedChange: (collapsed: boolean) => void;
}

export function PermissionGroup({
  group,
  value,
  readOnly,
  collapsed,
  onToggle,
  onCollapsedChange,
}: PermissionGroupProps) {
  const t = useT();
  const baseId = useId();
  const still = useReducedMotion();
  const name = t(`teams.permissionGroups.${group.id}`);
  const picked = group.permissions.filter((permission) => value.includes(permission)).length;
  const total = group.permissions.length;
  const all = picked === total;
  const bodyId = `${baseId}-body`;

  return (
    <section className="rounded-xl bg-foreground/[0.025]">
      <div className="flex items-center gap-3 py-1.5 pr-1.5 pl-3.5">
        <Checkbox
          checked={picked === 0 ? false : all ? true : "indeterminate"}
          onCheckedChange={(checked) => onToggle(group.permissions, checked)}
          label={t("teams.rolesPage.toggleGroup", { group: name })}
          disabled={readOnly}
        />
        <button
          type="button"
          onClick={() => onCollapsedChange(!collapsed)}
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-left outline-none focus-visible:underline"
        >
          <span className="truncate text-[13px] font-semibold">{name}</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {picked}/{total}
          </span>
        </button>
        {!readOnly && (
          <button
            type="button"
            aria-pressed={all}
            aria-label={t("teams.rolesPage.selectGroupLabel", { group: name })}
            onClick={() => onToggle(group.permissions, !all)}
            className={cn(
              "h-7 rounded-md px-2 text-[12px] font-medium outline-none transition-colors duration-150 hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring/25",
              all ? "text-primary" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t("teams.rolesPage.selectGroup")}
          </button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t(collapsed ? "teams.rolesPage.expandGroup" : "teams.rolesPage.collapseGroup", { group: name })}
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          onClick={() => onCollapsedChange(!collapsed)}
        >
          <m.span
            initial={false}
            animate={{ rotate: collapsed ? -90 : 0 }}
            transition={still ? UI_REDUCED_MOTION : UI_SPRING}
            className="flex"
          >
            <HugeiconsIcon icon={ArrowDown01Icon} size={16} strokeWidth={1.8} />
          </m.span>
        </Button>
      </div>
      <AnimatedHeight>
        <div id={bodyId} className="relative">
          <AnimatePresence initial={false} mode="popLayout">
            {!collapsed && (
              <m.div
                key="body"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={CROSSFADE}
                className="grid gap-0.5 px-1.5 pb-1.5 sm:grid-cols-2"
              >
                {group.permissions.map((permission) => (
                  <PermissionRow
                    key={permission}
                    id={`${baseId}-${permission}`}
                    permission={permission}
                    checked={value.includes(permission)}
                    readOnly={readOnly}
                    onToggle={(checked) => onToggle([permission], checked)}
                  />
                ))}
              </m.div>
            )}
          </AnimatePresence>
        </div>
      </AnimatedHeight>
    </section>
  );
}

interface PermissionRowProps {
  id: string;
  permission: TeamPermission;
  checked: boolean;
  readOnly: boolean;
  onToggle: (checked: boolean) => void;
}

function PermissionRow({ id, permission, checked, readOnly, onToggle }: PermissionRowProps) {
  const t = useT();
  const label = t(`teams.permissions.${permission}.label`);

  return (
    <div
      className={cn(
        "flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg px-2 transition-colors duration-150 sm:min-h-10",
        !readOnly && "hover:bg-foreground/[0.04]",
      )}
    >
      <Checkbox id={id} checked={checked} onCheckedChange={onToggle} label={label} disabled={readOnly} />
      <label
        htmlFor={id}
        className={cn(
          "min-w-0 py-1 text-[13px] leading-snug font-medium",
          readOnly ? "cursor-default text-muted-foreground" : "cursor-pointer",
        )}
      >
        {label}
      </label>
      <Tooltip content={t(`teams.permissions.${permission}.description`)} openOnTap>
        <button
          type="button"
          aria-label={t("teams.rolesPage.about", { name: label })}
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground/70 outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/25"
        >
          <HugeiconsIcon icon={InformationCircleIcon} size={14} strokeWidth={1.7} />
        </button>
      </Tooltip>
      {SENSITIVE_PERMISSIONS.includes(permission) && (
        <span className="ml-auto flex shrink-0 items-center gap-1 rounded-full bg-destructive/10 px-1.5 py-0.5 text-[10.5px] font-medium text-destructive">
          <HugeiconsIcon icon={Alert02Icon} size={11} strokeWidth={2} aria-hidden />
          {t("teams.rolesPage.sensitive")}
        </span>
      )}
    </div>
  );
}
