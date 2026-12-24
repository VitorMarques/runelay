import { Brain02Icon, Cancel01Icon, Link04Icon, MagicWand01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import type { SourceView } from "@runelay/shared";
import { Link } from "@tanstack/react-router";
import { AnimatePresence, m } from "motion/react";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/action/button";
import { UI_SPRING } from "@/components/ui/display/spring";
import { useT } from "@/lib/i18n";
import { useBulkSourceActions } from "@/modules/sources/hooks/use-bulk-source-actions";
import { LinkContextDialog } from "./link-context-dialog";

const CHIP_LINK = "min-w-0 truncate py-1 font-mono text-[12px] underline-offset-4 hover:underline";

interface ContextChipProps {
  icon: IconSvgElement;
  removeLabel: string;
  onRemove: () => void;
  children: ReactNode;
}

function ContextChip({ icon, removeLabel, onRemove, children }: ContextChipProps) {
  return (
    <m.li
      layout
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.92 }}
      transition={UI_SPRING}
      className="flex min-h-8 max-w-full items-center gap-1.5 rounded-md bg-foreground/[0.06] pl-2 text-foreground sm:min-h-7"
    >
      <HugeiconsIcon icon={icon} size={13} strokeWidth={1.7} className="shrink-0 text-muted-foreground" aria-hidden />
      {children}
      <button
        type="button"
        aria-label={removeLabel}
        onClick={onRemove}
        className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 sm:size-7"
      >
        <HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={1.8} />
      </button>
    </m.li>
  );
}

interface SourceContextSectionProps {
  source: SourceView;
}

export function SourceContextSection({ source }: SourceContextSectionProps) {
  const t = useT();
  const { context } = useBulkSourceActions();
  const [linking, setLinking] = useState(false);
  const { name } = source;
  const { memories, skills } = source.context;

  const unlink = (input: { memories?: string[]; skills?: string[] }) =>
    context.mutate({ names: [name], mode: "remove", memories: [], skills: [], ...input });

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="text-sm font-semibold">{t("teams.context.title")}</h2>
          <p className="text-[12px] text-pretty text-muted-foreground">{t("teams.context.description")}</p>
        </div>
        <Button size="sm" variant="glass" onClick={() => setLinking(true)}>
          <HugeiconsIcon icon={Link04Icon} strokeWidth={1.6} />
          {t("teams.context.link")}
        </Button>
      </div>

      {memories.length + skills.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          <AnimatePresence initial={false}>
            {memories.map((slug) => (
              <ContextChip
                key={`memory:${slug}`}
                icon={Brain02Icon}
                removeLabel={t("teams.context.unlink", { name: slug })}
                onRemove={() => unlink({ memories: [slug] })}
              >
                <Link to="/memory/$slug" params={{ slug }} className={CHIP_LINK}>
                  {slug}
                </Link>
              </ContextChip>
            ))}
            {skills.map((slug) => (
              <ContextChip
                key={`skill:${slug}`}
                icon={MagicWand01Icon}
                removeLabel={t("teams.context.unlink", { name: slug })}
                onRemove={() => unlink({ skills: [slug] })}
              >
                <Link to="/skills/$slug" params={{ slug }} className={CHIP_LINK}>
                  {slug}
                </Link>
              </ContextChip>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <LinkContextDialog names={[name]} open={linking} onOpenChange={setLinking} />
    </section>
  );
}
