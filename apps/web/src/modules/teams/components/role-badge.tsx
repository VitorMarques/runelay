import { HugeiconsIcon } from "@hugeicons/react";
import type { SelectOption } from "@/components/ui/form/select";
import { Select } from "@/components/ui/form/select";
import { cn } from "@/lib/utils";
import { ROLE_ICON_GLYPH, ROLE_TINT_CLASS } from "@/modules/teams/constants/role-appearance.constants";
import { useRoleAppearance } from "@/modules/teams/hooks/use-role-appearance";

interface RoleBadgeProps {
  role: string;
  label: string;
  select?: {
    label: string;
    options: SelectOption<string>[];
    onChange: (role: string) => void;
  };
  className?: string;
}

const BADGE = "h-6 max-w-full rounded-full px-2 text-[12px] font-medium";

export function RoleBadge({ role, label, select, className }: RoleBadgeProps) {
  const { icon, color } = useRoleAppearance(role);
  const glyph = (
    <HugeiconsIcon icon={ROLE_ICON_GLYPH[icon]} size={13} strokeWidth={1.8} className="shrink-0" aria-hidden />
  );

  if (select)
    return (
      <Select
        variant="bare"
        align="start"
        label={select.label}
        value={role}
        onChange={select.onChange}
        options={select.options}
        placeholder={label}
        leading={glyph}
        className={cn(BADGE, ROLE_TINT_CLASS[color], className)}
      />
    );

  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1", BADGE, ROLE_TINT_CLASS[color], className)}>
      {glyph}
      <span className="truncate">{label}</span>
    </span>
  );
}
