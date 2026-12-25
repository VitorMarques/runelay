import type { IconSvgElement } from "@hugeicons/react";
import type { TeamPermission } from "@runelay/shared";
import type { LinkOptions } from "@tanstack/react-router";
import type { MessageKey } from "@/lib/i18n";

export interface NavLinkItem {
  label: MessageKey;
  icon: IconSvgElement;
  link: LinkOptions;
  exact?: boolean;
  permission?: TeamPermission;
}

export interface NavSection {
  label: MessageKey;
  items: NavLinkItem[];
}

export interface NavCategory {
  id: string;
  label: MessageKey;
  icon: IconSvgElement;
  link: LinkOptions;
  paths: string[];
  showInstalled?: boolean;
  showMemoryFolders?: boolean;
  sections: NavSection[];
}
