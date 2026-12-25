import type { MemoryFolderView } from "@runelay/shared";

export class MemoryFolderAccessError extends Error {
  readonly folder: MemoryFolderView;
  readonly reason: unknown;

  constructor(folder: MemoryFolderView, reason: unknown) {
    super("folder saved without its access");
    this.folder = folder;
    this.reason = reason;
  }
}
