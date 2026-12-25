import { Delete02Icon, Logout03Icon } from "@hugeicons/core-free-icons";
import { type MemberView, type MeView, OWNER_ROLE } from "@runelay/shared";
import { UserAvatar } from "@/components/layout/user-avatar";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { MEMBER_GRID, ROW_ACTIONS, ROW_HOVER } from "@/modules/teams/constants/teams.constants";
import { useCan } from "@/modules/teams/hooks/use-can";
import { useMemberActions } from "@/modules/teams/hooks/use-member-actions";
import { useRoleOptions } from "@/modules/teams/hooks/use-role-options";
import { roleLabel } from "@/modules/teams/utils/role-label";
import { MoreMenu, type MoreMenuItem } from "./more-menu";
import { RoleBadge } from "./role-badge";

interface MemberRowProps {
  member: MemberView;
  me: MeView;
}

export function MemberRow({ member, me }: MemberRowProps) {
  const t = useT();
  const roleOptions = useRoleOptions();
  const canManage = useCan("members.manage");
  const { changeRole, remove, leave } = useMemberActions(member, me);
  const self = member.userId === me.user.id;
  const owner = member.role === OWNER_ROLE;
  const manageable = canManage && !owner && !self;
  const label = roleLabel(member.role, member.roleName, t);
  const items: MoreMenuItem[] = [];
  if (manageable)
    items.push({
      id: "remove",
      label: t("teams.members.remove"),
      icon: Delete02Icon,
      destructive: true,
      confirm: {
        title: t("teams.members.removeTitle", { name: member.name }),
        description: t("teams.members.removeDescription"),
        confirmLabel: t("teams.members.remove"),
        onConfirm: () => remove.mutate(),
      },
    });
  if (self && !owner)
    items.push({
      id: "leave",
      label: t("teams.members.leave"),
      icon: Logout03Icon,
      destructive: true,
      confirm: {
        title: t("teams.members.leaveTitle", { name: me.organization.name }),
        description: t("teams.members.leaveDescription"),
        confirmLabel: t("teams.members.leave"),
        onConfirm: () => leave.mutateAsync(),
      },
    });

  return (
    <div className={cn(MEMBER_GRID, "group rounded-lg px-3 py-2.5", ROW_HOVER)}>
      <div className="flex min-w-0 items-center gap-3">
        <UserAvatar name={member.name} seed={member.userId} image={member.image} className="size-8 text-[11px]" />
        <div className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[13px] font-medium">{member.name}</span>
            {self && (
              <span className="shrink-0 rounded-full bg-foreground/[0.06] px-1.5 py-px text-[10.5px] font-medium text-muted-foreground">
                {t("teams.members.you")}
              </span>
            )}
          </span>
          <span className="truncate text-xs text-muted-foreground">{member.email}</span>
        </div>
      </div>
      <div className="col-start-1 flex min-w-0 items-center gap-2 pl-11 sm:contents">
        <div className="flex min-w-0">
          <RoleBadge
            role={member.role}
            label={label}
            select={
              manageable
                ? {
                    label: t("teams.members.changeRole", { name: member.name }),
                    options: roleOptions,
                    onChange: (role) => changeRole.mutate(role),
                  }
                : undefined
            }
          />
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">{formatDate(member.createdAt)}</span>
      </div>
      <div
        className={cn(
          "col-start-2 row-span-2 row-start-1 flex justify-end sm:col-start-auto sm:row-span-1 sm:row-start-auto",
          ROW_ACTIONS,
        )}
      >
        <MoreMenu label={t("teams.members.actions", { name: member.name })} items={items} />
      </div>
    </div>
  );
}
