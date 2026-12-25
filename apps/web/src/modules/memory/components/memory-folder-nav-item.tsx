import { Delete02Icon, Folder01Icon, MoreHorizontalIcon, PencilEdit02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { MemoryFolderView } from "@runelay/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import { AnimatePresence, m } from "motion/react";
import { type MouseEvent, useRef, useState } from "react";
import { UI_SPRING } from "@/components/ui/display/spring";
import { ConfirmPopover } from "@/components/ui/overlay/confirm-popover";
import { DropdownMenu } from "@/components/ui/overlay/dropdown-menu";
import { DropdownMenuItem } from "@/components/ui/overlay/dropdown-menu-item";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { FOLDER_ICON_CLASS } from "@/modules/memory/constants/memory-folder.constants";
import { isDraftFolder, useMemoryFolderActions } from "@/modules/memory/hooks/use-memory-folder-actions";
import { findFolder, isRestrictedRoot } from "@/modules/memory/utils/memory-folders";
import { useCan } from "@/modules/teams/hooks/use-can";
import { MemoryFolderDialog } from "./memory-folder-dialog";
import { MemoryFolderLock } from "./memory-folder-lock";

interface MemoryFolderNavItemProps {
  id: string;
  name: string;
  count: number;
  scope: string;
  activeFolder?: string;
  onMemory: boolean;
  folder?: MemoryFolderView;
  folders: MemoryFolderView[];
  nested?: boolean;
  manageable?: boolean;
  onNavigate?: () => void;
}

export function MemoryFolderNavItem({
  id,
  name,
  count,
  scope,
  activeFolder,
  onMemory,
  folder,
  folders,
  nested = false,
  manageable = false,
  onNavigate,
}: MemoryFolderNavItemProps) {
  const t = useT();
  const navigate = useNavigate();
  const canRestrict = useCan("roles.manage");
  const { remove } = useMemoryFolderActions();
  const moreRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const active = activeFolder === id;
  const next = active ? undefined : id;
  const editable = manageable || (canRestrict && folder?.parentId === null);
  const withMenu = editable && folder !== undefined && !isDraftFolder(folder.id);
  const deleteLocked = isRestrictedRoot(folder);
  const restrictedParent = folder?.roleIds ? findFolder(folders, folder.parentId) : undefined;

  const openMenu = (event: MouseEvent) => {
    if (!withMenu) return;
    event.preventDefault();
    setMenuOpen(true);
  };

  return (
    <div className="group relative">
      <Link
        to="/memory"
        search={(prev) => ({ ...(onMemory ? prev : {}), folder: next })}
        onClick={onNavigate}
        onContextMenu={openMenu}
        aria-current={active ? "page" : undefined}
        className={cn(
          "relative flex min-h-11 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors duration-200 lg:min-h-8",
          nested && "pl-8",
          active ? "text-foreground" : "text-panel-item hover:bg-sidebar-active hover:text-foreground",
        )}
      >
        {active && (
          <m.span
            layoutId={`${scope}-memory-folder-active`}
            transition={UI_SPRING}
            className="absolute inset-0 rounded-md bg-sidebar-active ring-1 ring-border/50"
          />
        )}
        <HugeiconsIcon
          icon={Folder01Icon}
          size={16}
          strokeWidth={1.5}
          className={cn(
            "relative shrink-0",
            folder ? cn("fill-current", FOLDER_ICON_CLASS[folder.color]) : "text-muted-foreground",
          )}
        />
        <span className="relative min-w-0 flex-1 truncate">{name}</span>
        <AnimatePresence initial={false}>{folder?.roleIds && <MemoryFolderLock key="lock" />}</AnimatePresence>
        <span
          className={cn(
            "relative text-[11px] text-muted-foreground tabular-nums transition-opacity duration-200",
            withMenu &&
              "group-hover:opacity-0 group-has-[:focus-visible]:opacity-0 group-has-[[data-state=open]]:opacity-0 [@media(hover:none)]:mr-7",
          )}
        >
          {count}
        </span>
      </Link>
      {withMenu && folder && (
        <DropdownMenu
          open={menuOpen}
          onOpenChange={setMenuOpen}
          align="start"
          className="w-48"
          trigger={
            <button
              ref={moreRef}
              type="button"
              aria-label={t("memory.folders.more")}
              className="pressable absolute top-1/2 right-1 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground opacity-0 outline-none transition-[opacity,color] duration-200 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/25 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100 lg:size-6"
            >
              <HugeiconsIcon icon={MoreHorizontalIcon} size={14} strokeWidth={1.6} />
            </button>
          }
        >
          <DropdownMenuItem icon={PencilEdit02Icon} onSelect={() => setEditing(true)}>
            {t("memory.folders.edit")}
          </DropdownMenuItem>
          {manageable && (
            <DropdownMenuItem
              icon={Delete02Icon}
              destructive
              disabled={deleteLocked}
              onSelect={() => setConfirming(true)}
            >
              {t("memory.folders.delete")}
            </DropdownMenuItem>
          )}
          {manageable && deleteLocked && (
            <p className="px-2.5 pb-1.5 text-xs text-pretty text-muted-foreground">
              {t("memory.folders.access.deleteLocked")}
            </p>
          )}
        </DropdownMenu>
      )}
      {withMenu && folder && (
        <ConfirmPopover
          open={confirming}
          onOpenChange={setConfirming}
          anchorRef={moreRef}
          align="start"
          title={t("memory.folders.deleteTitle", { name: folder.name })}
          description={
            restrictedParent
              ? t("memory.folders.access.deleteChildDescription", { name: restrictedParent.name })
              : t("memory.folders.deleteDescription")
          }
          confirmLabel={t("memory.folders.delete")}
          onConfirm={() => {
            if (active) navigate({ to: "/memory", search: (prev) => ({ ...prev, folder: undefined }), replace: true });
            remove.mutate(folder);
          }}
        />
      )}
      {withMenu && folder && (
        <MemoryFolderDialog
          key={folder.id}
          open={editing}
          onOpenChange={setEditing}
          folders={folders}
          folder={folder}
        />
      )}
    </div>
  );
}
