import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { useState } from "react";
import { Button } from "@/components/ui/action/button";
import { CommandBlock } from "@/components/ui/display/command-block";
import { UI_REDUCED_MOTION, UI_SPRING } from "@/components/ui/display/spring";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { CLIENT_SNIPPETS } from "@/modules/api-keys/constants/client-snippets.constants";
import { ClientLogo } from "@/modules/setup/components/client-logo";

interface ClientSnippetsProps {
  apiKey: string;
}

export function ClientSnippets({ apiKey }: ClientSnippetsProps) {
  const t = useT();
  const [open, setOpen] = useState<string | null>(null);
  const transition = useReducedMotion() ? UI_REDUCED_MOTION : UI_SPRING;
  const url = `${window.location.origin}/v1/mcp`;

  return (
    <div className="flex flex-col gap-1">
      {CLIENT_SNIPPETS.map((entry, position) => {
        const { client, build } = entry;
        const name = "labelKey" in entry ? t(entry.labelKey) : client;
        const file = "fileKey" in entry ? t(entry.fileKey) : entry.file;
        const expanded = open === client;
        const panelId = `client-snippet-${position}`;
        return (
          <div key={client} className="flex flex-col">
            <div className="flex h-11 items-center gap-2.5">
              <ClientLogo logo={entry.logo} />
              <span className="text-[13px] font-medium">{name}</span>
              <span className="flex-1 truncate text-xs text-muted-foreground">{file}</span>
              <Button
                variant="glass"
                size="sm"
                aria-expanded={expanded}
                aria-controls={panelId}
                onClick={() => setOpen(expanded ? null : client)}
              >
                {t("apiKeys.snippets.install")}
                <HugeiconsIcon
                  icon={ArrowDown01Icon}
                  strokeWidth={1.8}
                  className={cn("transition-transform duration-200", expanded && "rotate-180")}
                />
              </Button>
            </div>
            <AnimatePresence initial={false}>
              {expanded && (
                <m.div
                  key="snippet"
                  id={panelId}
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={transition}
                  className="overflow-hidden"
                >
                  <div className="pt-1 pb-2">
                    <CommandBlock
                      value={build(url, apiKey)}
                      secret={apiKey}
                      label={t("apiKeys.snippets.copy", { client: name })}
                    />
                  </div>
                </m.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}
