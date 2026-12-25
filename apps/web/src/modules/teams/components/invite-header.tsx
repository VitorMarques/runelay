import type { InvitationPreviewView } from "@runelay/shared";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { OrganizationTile } from "@/modules/organizations/components/organization-tile";
import { roleInlineLabel } from "@/modules/teams/utils/role-label";

interface InviteHeaderProps {
  preview: InvitationPreviewView;
  signInHint?: boolean;
}

export function InviteHeader({ preview, signInHint = false }: InviteHeaderProps) {
  const t = useT();
  const { organizationName, organizationLogo, email, role, roleName, expiresAt } = preview;

  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <OrganizationTile
        name={organizationName}
        seed={organizationName}
        logo={organizationLogo}
        className="size-14 rounded-xl text-xl shadow-lg"
      />
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-[-0.02em]">
          {t("teams.invite.title", { name: organizationName })}
        </h1>
        <p className="text-[13px] text-pretty text-muted-foreground">
          {t("teams.invite.description", {
            role: roleInlineLabel(role, roleName, t),
            date: formatDate(expiresAt),
          })}
        </p>
        {email && (
          <p className="text-[13px] text-pretty text-muted-foreground">{t("teams.invite.boundTo", { email })}</p>
        )}
        {signInHint && <p className="text-[13px] text-pretty text-muted-foreground">{t("teams.invite.signInHint")}</p>}
      </div>
    </div>
  );
}
