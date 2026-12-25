import type { MemoryFolderView } from "@runelay/shared";
import { AnimatePresence } from "motion/react";
import { MemoryFolderDot } from "./memory-folder-dot";
import { MemoryFolderLock } from "./memory-folder-lock";

interface MemoryFolderChipProps {
  folder: MemoryFolderView;
}

export function MemoryFolderChip({ folder }: MemoryFolderChipProps) {
  return (
    <span className="flex max-w-36 shrink-0 items-center gap-1.5 rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
      <MemoryFolderDot color={folder.color} className="size-1.5" />
      <span className="truncate">{folder.name}</span>
      <AnimatePresence initial={false}>{folder.roleIds && <MemoryFolderLock key="lock" />}</AnimatePresence>
    </span>
  );
}
