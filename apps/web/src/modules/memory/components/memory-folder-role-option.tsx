import { useId } from "react";
import { Checkbox } from "@/components/ui/form/checkbox";
import { cn } from "@/lib/utils";
import { RoleBadge } from "@/modules/teams/components/role-badge";

interface MemoryFolderRoleOptionProps {
  roleId: string;
  label: string;
  checked: boolean;
  lockedNote?: string;
  onToggle: (checked: boolean) => void;
}

export function MemoryFolderRoleOption({ roleId, label, checked, lockedNote, onToggle }: MemoryFolderRoleOptionProps) {
  const id = useId();

  return (
    <label
      htmlFor={id}
      className={cn("group/role flex min-h-11 items-center gap-3 sm:min-h-9", !lockedNote && "cursor-pointer")}
    >
      <span className="flex min-w-0 flex-1">
        <RoleBadge role={roleId} label={label} />
      </span>
      {lockedNote && <span className="shrink-0 text-xs text-muted-foreground">{lockedNote}</span>}
      <Checkbox
        id={id}
        checked={checked}
        disabled={Boolean(lockedNote)}
        onCheckedChange={onToggle}
        label={lockedNote ? `${label}, ${lockedNote}` : label}
        className={cn(!lockedNote && "group-hover/role:data-[state=unchecked]:bg-foreground/20")}
      />
    </label>
  );
}
