import { SquareLock02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { m } from "motion/react";
import { UI_SPRING } from "@/components/ui/display/spring";
import { useT } from "@/lib/i18n";

export function MemoryFolderLock() {
  const t = useT();

  return (
    <m.span
      role="img"
      aria-label={t("memory.folders.access.restricted")}
      title={t("memory.folders.access.restricted")}
      initial={{ opacity: 0, scale: 0.6 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.6 }}
      transition={UI_SPRING}
      className="relative flex shrink-0 text-muted-foreground"
    >
      <HugeiconsIcon icon={SquareLock02Icon} size={12} strokeWidth={1.8} aria-hidden />
    </m.span>
  );
}
