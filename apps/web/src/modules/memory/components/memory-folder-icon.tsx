import { Folder01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { MemoryFolderColor } from "@runelay/shared";
import { cn } from "@/lib/utils";
import { FOLDER_ICON_CLASS } from "@/modules/memory/constants/memory-folder.constants";

interface MemoryFolderIconProps {
  color?: MemoryFolderColor;
  className?: string;
}

export function MemoryFolderIcon({ color, className }: MemoryFolderIconProps) {
  return (
    <HugeiconsIcon
      icon={Folder01Icon}
      strokeWidth={1.5}
      aria-hidden
      className={cn(
        "size-4 shrink-0",
        color ? cn("fill-current", FOLDER_ICON_CLASS[color]) : "text-muted-foreground",
        className,
      )}
    />
  );
}
