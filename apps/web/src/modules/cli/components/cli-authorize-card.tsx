import type { CliAuthRequestView } from "@runelay/shared";
import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { AnimatePresence, m } from "motion/react";
import { LogoMark } from "@/components/brand/logo-mark";
import { Button } from "@/components/ui/action/button";
import { UI_SPRING } from "@/components/ui/display/spring";
import { formatDateTime } from "@/lib/format";
import { translate, translateError, useT } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { meQuery } from "@/modules/auth/api/session.api";
import { approveCliAuth } from "@/modules/cli/api/cli-auth.api";
import { CliAuthorized } from "@/modules/cli/components/cli-authorized";

interface CliAuthorizeCardProps {
  request: CliAuthRequestView;
}

const UNKNOWN_USER_PREFIX = "unknown@";

const deviceLabel = (device: string) =>
  device.startsWith(UNKNOWN_USER_PREFIX) ? device.slice(UNKNOWN_USER_PREFIX.length) : device;

export function CliAuthorizeCard({ request }: CliAuthorizeCardProps) {
  const t = useT();
  const navigate = useNavigate();
  const { data: me } = useSuspenseQuery(meQuery);
  const approve = useMutation({
    mutationFn: () => approveCliAuth({ code: request.code }),
    onError: (error) => toast(translateError(error), "error"),
  });

  const cancel = () => {
    toast(translate("cli.authorize.cancelled"), "info");
    navigate({ to: "/overview" });
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      {approve.isSuccess ? (
        <CliAuthorized key="done" />
      ) : (
        <m.div
          key="ask"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6, filter: "blur(2px)" }}
          transition={UI_SPRING}
          className="flex w-full flex-col gap-6"
        >
          <div className="flex flex-col items-center gap-4 text-center">
            <span className="flex size-14 items-center justify-center rounded-xl bg-app-icon shadow-lg">
              <LogoMark className="size-8" entrance />
            </span>
            <div className="flex flex-col gap-1">
              <h1 className="text-xl font-semibold tracking-[-0.02em]">{t("cli.authorize.title")}</h1>
              <p className="text-[13px] text-muted-foreground">
                {t("cli.authorize.requestFrom")}{" "}
                <span className="font-medium text-foreground">{deviceLabel(request.device)}</span>
              </p>
            </div>
          </div>

          <dl className="flex flex-col gap-2 rounded-xl bg-card px-4 py-4 text-[13px] shadow-xs">
            <div className="flex items-center justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">{t("cli.authorize.organization")}</dt>
              <dd className="truncate font-medium">{me.organization.name}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">{t("cli.authorize.code")}</dt>
              <dd className="font-mono font-semibold tracking-[0.08em] tabular-nums">{request.code}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">{t("cli.authorize.ip")}</dt>
              <dd className="truncate font-mono">{request.ip ?? t("cli.authorize.unknown")}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">{t("cli.authorize.app")}</dt>
              <dd className="truncate">{request.userAgent ?? t("cli.authorize.unknown")}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">{t("cli.authorize.requestedAt")}</dt>
              <dd className="tabular-nums">{formatDateTime(request.createdAt)}</dd>
            </div>
          </dl>

          <p className="text-center text-[13px] font-medium text-destructive">{t("cli.authorize.warning")}</p>

          <p className="text-center text-[13px] text-muted-foreground">{t("cli.authorize.scope")}</p>

          <div className="flex flex-col gap-2">
            <Button size="lg" loading={approve.isPending} onClick={() => approve.mutate()}>
              {t("cli.authorize.approve")}
            </Button>
            <Button size="lg" variant="ghost" disabled={approve.isPending} onClick={cancel}>
              {t("cli.authorize.cancel")}
            </Button>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
