import { Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { MEMORY_FOLDER_COLORS, ROLE_ICONS, type RoleColor, type RoleIcon } from "@runelay/shared";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { useId, useState } from "react";
import { UI_REDUCED_MOTION, UI_SPRING } from "@/components/ui/display/spring";
import { Popover } from "@/components/ui/overlay/popover";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { FOLDER_COLOR_LABEL, FOLDER_DOT_CLASS } from "@/modules/memory/constants/memory-folder.constants";
import {
  ROLE_ICON_GLYPH,
  ROLE_ICON_LABEL,
  ROLE_TEXT_CLASS,
  ROLE_TINT_CLASS,
} from "@/modules/teams/constants/role-appearance.constants";

interface RoleAppearance {
  icon: RoleIcon;
  color: RoleColor;
}

interface RoleAppearancePickerProps extends RoleAppearance {
  editable: boolean;
  onChange: (next: Partial<RoleAppearance>) => void;
}

const TILE = "relative flex size-11 shrink-0 items-center justify-center rounded-xl transition-colors duration-300";

export function RoleAppearancePicker({ icon, color, editable, onChange }: RoleAppearancePickerProps) {
  const t = useT();
  const still = useReducedMotion();
  const transition = still ? UI_REDUCED_MOTION : UI_SPRING;
  const layoutId = `role-icon-${useId()}`;
  const [open, setOpen] = useState(false);

  const glyph = (
    <AnimatePresence initial={false} mode="popLayout">
      <m.span
        key={icon}
        initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.6, rotate: -20 }}
        animate={{ opacity: 1, scale: 1, rotate: 0 }}
        exit={still ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
        transition={transition}
        className="flex"
      >
        <HugeiconsIcon icon={ROLE_ICON_GLYPH[icon]} size={22} strokeWidth={1.7} aria-hidden />
      </m.span>
    </AnimatePresence>
  );

  if (!editable) return <span className={cn(TILE, ROLE_TINT_CLASS[color])}>{glyph}</span>;

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      className="w-[15.5rem] p-3"
      trigger={
        <button
          type="button"
          aria-label={t("teams.rolesPage.appearance")}
          className={cn(
            TILE,
            ROLE_TINT_CLASS[color],
            "outline-none hover:brightness-110 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring/30 [transition-property:background-color,color,scale,filter]",
          )}
        >
          {glyph}
        </button>
      }
    >
      <div className="flex flex-col gap-3">
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-[11px] font-medium text-muted-foreground">{t("teams.rolesPage.icon")}</legend>
          <div className="grid grid-cols-5 gap-1">
            {ROLE_ICONS.map((key) => {
              const selected = key === icon;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected}
                  aria-label={t(ROLE_ICON_LABEL[key])}
                  title={t(ROLE_ICON_LABEL[key])}
                  onClick={() => onChange({ icon: key })}
                  className={cn(
                    "relative flex size-10 items-center justify-center rounded-lg outline-none transition-colors duration-150 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring/30",
                    selected
                      ? ROLE_TEXT_CLASS[color]
                      : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
                  )}
                >
                  {selected && (
                    <m.span
                      layoutId={layoutId}
                      transition={transition}
                      className={cn("absolute inset-0 rounded-lg", ROLE_TINT_CLASS[color])}
                    />
                  )}
                  <HugeiconsIcon icon={ROLE_ICON_GLYPH[key]} size={18} strokeWidth={1.7} className="relative" />
                </button>
              );
            })}
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-[11px] font-medium text-muted-foreground">{t("teams.rolesPage.color")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {MEMORY_FOLDER_COLORS.map((swatch) => {
              const selected = swatch === color;
              return (
                <button
                  key={swatch}
                  type="button"
                  aria-pressed={selected}
                  aria-label={t(FOLDER_COLOR_LABEL[swatch])}
                  title={t(FOLDER_COLOR_LABEL[swatch])}
                  onClick={() => onChange({ color: swatch })}
                  className={cn(
                    "relative flex size-6 items-center justify-center rounded-full text-background outline-none transition-[scale,box-shadow] duration-200 active:scale-90 focus-visible:ring-2 focus-visible:ring-ring/30",
                    FOLDER_DOT_CLASS[swatch],
                    selected && "shadow-[0_0_0_2px_var(--popover),0_0_0_4px_var(--ring)]",
                  )}
                >
                  {selected && (
                    <m.span
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={transition}
                    >
                      <HugeiconsIcon icon={Tick02Icon} size={12} strokeWidth={2.6} />
                    </m.span>
                  )}
                </button>
              );
            })}
          </div>
        </fieldset>
      </div>
    </Popover>
  );
}
