import type { MemoryFolderColor, OrganizationRole } from "@runelay/shared";
import type { MessageKey } from "@/lib/i18n";

export const FOLDER_ACCESS_ALWAYS: readonly OrganizationRole[] = ["owner", "admin"];

export const FOLDER_ACCESS_ERROR_MS = 8000;

export const FOLDER_DOT_CLASS: Record<MemoryFolderColor, string> = {
  yellow: "bg-folder-yellow",
  blue: "bg-folder-blue",
  green: "bg-folder-green",
  pink: "bg-folder-pink",
  purple: "bg-folder-purple",
  orange: "bg-folder-orange",
  teal: "bg-folder-teal",
  red: "bg-folder-red",
  gray: "bg-folder-gray",
};

export const FOLDER_COLOR_LABEL: Record<MemoryFolderColor, MessageKey> = {
  yellow: "memory.folders.colors.yellow",
  blue: "memory.folders.colors.blue",
  green: "memory.folders.colors.green",
  pink: "memory.folders.colors.pink",
  purple: "memory.folders.colors.purple",
  orange: "memory.folders.colors.orange",
  teal: "memory.folders.colors.teal",
  red: "memory.folders.colors.red",
  gray: "memory.folders.colors.gray",
};

export const FOLDER_COLOR_TOKEN = (color: MemoryFolderColor) => `--folder-${color}`;

export const FOLDER_ICON_CLASS: Record<MemoryFolderColor, string> = {
  yellow: "text-folder-yellow",
  blue: "text-folder-blue",
  green: "text-folder-green",
  pink: "text-folder-pink",
  purple: "text-folder-purple",
  orange: "text-folder-orange",
  teal: "text-folder-teal",
  red: "text-folder-red",
  gray: "text-folder-gray",
};
