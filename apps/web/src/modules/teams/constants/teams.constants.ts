import type { Visibility } from "@runelay/shared";

export const VISIBILITY_VALUES = ["shared", "private"] as const satisfies readonly Visibility[];

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const MEMBER_GRID =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,11rem)_7.5rem_3rem] sm:gap-y-0";

export const ROW_HOVER = "transition-colors duration-150 hover:bg-foreground/[0.04]";

export const ROW_ACTIONS =
  "transition-opacity duration-150 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100 pointer-fine:has-[[data-state=open]]:opacity-100";
