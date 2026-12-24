import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { SourceToolView } from "@runelay/shared";
import { AnimatePresence, m } from "motion/react";
import { useId, useState } from "react";
import { UI_SPRING } from "@/components/ui/display/spring";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const readableName = (name: string) => {
  const words = name.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

interface SourceToolRowProps {
  tool: SourceToolView;
}

export function SourceToolRow({ tool }: SourceToolRowProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <li className={cn("rounded-lg transition-colors duration-200", open ? "bg-muted/50" : "hover:bg-muted/50")}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center gap-4 rounded-lg px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
      >
        <span className="min-w-0 truncate text-[13px] font-medium sm:w-56 sm:shrink-0">{readableName(tool.name)}</span>
        <span className="hidden min-w-0 flex-1 truncate text-[12px] text-muted-foreground sm:block">
          {!open && tool.description}
        </span>
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          size={16}
          strokeWidth={1.6}
          className={cn(
            "ml-auto shrink-0 text-muted-foreground transition-transform duration-200",
            open && "rotate-180",
          )}
        />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <m.div
            id={panelId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={UI_SPRING}
            className="overflow-hidden"
          >
            <div className="flex flex-col gap-3 px-3 pt-1 pb-4 text-[13px]">
              <code className="w-fit max-w-full break-all text-[12px] text-muted-foreground">{tool.name}</code>
              {tool.description && (
                <p className="max-w-prose whitespace-pre-line break-words text-muted-foreground">{tool.description}</p>
              )}
              {tool.params.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">{t("sources.toolList.noParams")}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {tool.params.map((param) => (
                    <li key={param.name} className="flex flex-col gap-0.5">
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <code className="break-all text-[12px] font-medium">{param.name}</code>
                        <span className="text-[11px] text-muted-foreground">
                          {[param.type, param.required && t("sources.toolList.required")].filter(Boolean).join(", ")}
                        </span>
                      </span>
                      {param.description && (
                        <span className="max-w-prose break-words text-[12px] text-muted-foreground">
                          {param.description}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </li>
  );
}
