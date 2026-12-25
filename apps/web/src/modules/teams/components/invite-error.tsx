import { Alert02Icon } from "@hugeicons/core-free-icons";
import { type ErrorComponentProps, Link } from "@tanstack/react-router";
import { m } from "motion/react";
import { buttonVariants } from "@/components/ui/action/button";
import { EmptyState } from "@/components/ui/display/empty-state";
import { UI_SPRING } from "@/components/ui/display/spring";
import { translateError, useT } from "@/lib/i18n";

export function InviteError({ error }: ErrorComponentProps) {
  const t = useT();

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <m.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={UI_SPRING}
        className="w-full max-w-sm"
      >
        <EmptyState
          icon={Alert02Icon}
          title={t("teams.invite.invalidTitle")}
          description={translateError(error, t("teams.invite.invalidDescription"))}
          action={
            <Link to="/overview" className={buttonVariants({ size: "sm", variant: "glass" })}>
              {t("teams.invite.goHome")}
            </Link>
          }
        />
      </m.div>
    </main>
  );
}
