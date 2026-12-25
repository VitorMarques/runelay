import { Delete02Icon, Link01Icon, Mail01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { InvitationView } from "@runelay/shared";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { MEMBER_GRID, ROW_ACTIONS, ROW_HOVER } from "@/modules/teams/constants/teams.constants";
import { isDraftInvite, useRevokeInvitation } from "@/modules/teams/hooks/use-invitation-actions";
import { roleLabel } from "@/modules/teams/utils/role-label";
import { MoreMenu } from "./more-menu";
import { RoleBadge } from "./role-badge";

interface InviteRowProps {
  invitation: InvitationView;
}

export function InviteRow({ invitation }: InviteRowProps) {
  const t = useT();
  const revoke = useRevokeInvitation(invitation);
  const name = invitation.label ?? t("teams.invitations.unnamed");

  return (
    <div
      className={cn(
        MEMBER_GRID,
        "group rounded-lg border border-dotted border-muted-foreground/35 px-3 py-2.5",
        ROW_HOVER,
      )}
    >
      <div className="flex min-w-0 items-center gap-3 opacity-60">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/50 text-muted-foreground">
          <HugeiconsIcon icon={Mail01Icon} size={14} strokeWidth={1.6} aria-hidden />
        </span>
        <div className="flex min-w-0 flex-col">
          <span className={cn("truncate text-[13px] font-medium", !invitation.label && "text-muted-foreground")}>
            {name}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {t("teams.invitations.meta", { date: formatDate(invitation.expiresAt) })}
          </span>
        </div>
      </div>
      <div className="col-start-1 flex min-w-0 items-center gap-2 pl-11 opacity-60 sm:contents">
        <div className="flex min-w-0 sm:opacity-60">
          <RoleBadge role={invitation.role} label={roleLabel(invitation.role, invitation.roleName, t)} />
        </div>
        <span className="text-xs text-muted-foreground sm:opacity-60">{t("teams.invitations.pending")}</span>
      </div>
      <div
        className={cn(
          "col-start-2 row-span-2 row-start-1 flex justify-end sm:col-start-auto sm:row-span-1 sm:row-start-auto",
          ROW_ACTIONS,
        )}
      >
        <MoreMenu
          label={t("teams.members.actions", { name })}
          disabled={isDraftInvite(invitation.id)}
          items={[
            {
              id: "copy",
              label: t("teams.invitations.copy"),
              icon: Link01Icon,
              disabled: true,
              hint: t("teams.invitations.copyHint"),
            },
            {
              id: "revoke",
              label: t("teams.invitations.revoke"),
              icon: Delete02Icon,
              destructive: true,
              confirm: {
                title: t("teams.invitations.revokeTitle"),
                description: t("teams.invitations.revokeDescription"),
                confirmLabel: t("teams.invitations.revoke"),
                onConfirm: () => revoke.mutate(),
              },
            },
          ]}
        />
      </div>
    </div>
  );
}
