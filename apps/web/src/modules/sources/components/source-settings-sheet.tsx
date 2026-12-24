import type { SourceView } from "@runelay/shared";
import { Sheet } from "@/components/ui/overlay/sheet";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useBulkSourceActions } from "@/modules/sources/hooks/use-bulk-source-actions";
import { VisibilityRow } from "@/modules/teams/components/visibility-row";
import { GoogleOAuthClientForm } from "./google-oauth-client-form";
import { SourceCacheRow } from "./source-cache-row";
import { SourceConnectButton } from "./source-connect-button";
import { SourceContextSection } from "./source-context-section";
import { SourceEditor } from "./source-editor";

interface SourceSettingsSheetProps {
  source: SourceView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SourceSettingsSheet({ source, open, onOpenChange }: SourceSettingsSheetProps) {
  const t = useT();
  const { visibility } = useBulkSourceActions();
  const { name, config, connectedAt } = source;
  const hasAccount = config.kind === "google" || config.kind === "mcp";

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("sources.panel.settings")}
      description={name}
      contentClassName="w-[min(30rem,calc(100vw-1.5rem))]"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4">
        {hasAccount && (
          <div className="flex min-h-11 items-center gap-3 rounded-lg bg-muted/50 px-3 py-1.5 sm:min-h-10">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[13px] font-medium">{t("sources.panel.account")}</span>
              <span className="truncate text-[12px] text-muted-foreground">
                {[source.google?.email, connectedAt && t("sources.loginOn", { date: formatDate(connectedAt) })]
                  .filter(Boolean)
                  .join(" · ") || t("sources.panel.notConnected")}
              </span>
            </span>
            <SourceConnectButton source={source} />
          </div>
        )}
        <VisibilityRow
          area="sources"
          value={source.visibility}
          onChange={(next) => visibility.mutate({ names: [name], visibility: next })}
        />
        <SourceCacheRow source={source} />
        <SourceContextSection source={source} />
        {config.kind === "google" ? (
          <GoogleOAuthClientForm key={source.updatedAt} source={source} />
        ) : (
          <SourceEditor key={source.updatedAt} source={source} config={config} />
        )}
      </div>
    </Sheet>
  );
}
