import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { m } from "motion/react";
import { Button } from "@/components/ui/action/button";
import { UI_SPRING } from "@/components/ui/display/spring";
import { translate, useT } from "@/lib/i18n";
import { type RawSearch, searchEnum, searchString, searchValidator } from "@/lib/search-params";
import { meQuery } from "@/modules/auth/api/session.api";
import { LoginForm } from "@/modules/auth/components/login-form";
import { invitationPreviewQuery } from "@/modules/teams/api/teams.api";
import { InviteError } from "@/modules/teams/components/invite-error";
import { InviteHeader } from "@/modules/teams/components/invite-header";
import { useAcceptInvitation } from "@/modules/teams/hooks/use-accept-invitation";
import { useChangeInviteAccount } from "@/modules/teams/hooks/use-change-invite-account";

const validateSearch = searchValidator((search: RawSearch) => ({
  token: searchString(search.token) ?? "",
  mode: searchEnum(["signin", "signup"], search.mode),
}));

export const Route = createFileRoute("/invite")({
  validateSearch,
  loaderDeps: ({ search }) => ({ token: search.token }),
  loader: async ({ context, deps }) => {
    if (!deps.token) throw new Error(translate("teams.invite.missing"));
    const [, me] = await Promise.all([
      context.queryClient.ensureQueryData(invitationPreviewQuery(deps.token)),
      context.queryClient.ensureQueryData(meQuery).catch(() => null),
    ]);
    return { signedInEmail: me?.user.email ?? null };
  },
  errorComponent: InviteError,
  component: InvitePage,
});

function InvitePage() {
  const t = useT();
  const { token, mode } = Route.useSearch();
  const { signedInEmail } = Route.useLoaderData();
  const { data: preview } = useSuspenseQuery(invitationPreviewQuery(token));
  const accept = useAcceptInvitation(token);
  const changeAccount = useChangeInviteAccount(token);

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      {signedInEmail ? (
        <m.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={UI_SPRING}
          className="flex w-full max-w-sm flex-col gap-6"
        >
          <InviteHeader preview={preview} />
          <div className="flex flex-col gap-2">
            <Button
              size="lg"
              loading={accept.isPending}
              disabled={changeAccount.isPending}
              onClick={() => accept.mutate()}
            >
              {t("teams.invite.join")}
            </Button>
            <Button
              size="lg"
              variant="ghost"
              loading={changeAccount.isPending}
              disabled={accept.isPending}
              onClick={() => changeAccount.mutate()}
            >
              {t("teams.invite.useAnotherAccount")}
            </Button>
          </div>
          <p className="text-center text-[13px] break-words text-muted-foreground">
            {t("teams.invite.signedInAs", { email: signedInEmail })}
          </p>
        </m.div>
      ) : (
        <LoginForm
          mode={mode ?? "signup"}
          invite={{ token, onAuthenticated: () => accept.mutateAsync() }}
          header={<InviteHeader preview={preview} signInHint />}
        />
      )}
    </main>
  );
}
