import type { MemoryFolderView } from "@runelay/shared";

export interface MemoryFolderRow extends Omit<MemoryFolderView, "memoryCount" | "roleIds"> {
  restricted: 0 | 1;
}

export interface MemoryFolderViewRow extends Omit<MemoryFolderView, "roleIds"> {
  roleIds: string | null;
}
