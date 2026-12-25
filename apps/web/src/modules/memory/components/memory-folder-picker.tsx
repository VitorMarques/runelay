import { ArrowDown01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { MemoryFolderView } from "@runelay/shared";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/action/button";
import { Popover } from "@/components/ui/overlay/popover";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { findFolder, orderFolders } from "@/modules/memory/utils/memory-folders";
import { MemoryFolderIcon } from "./memory-folder-icon";

interface MemoryFolderPickerProps {
  folders: MemoryFolderView[];
  value?: string | null;
  onChange: (folderId: string | null) => void;
  noneLabel?: string;
  trigger?: ReactNode;
  align?: "start" | "center" | "end";
  side?: "top" | "bottom";
  className?: string;
}

export function MemoryFolderPicker({
  folders,
  value,
  onChange,
  noneLabel,
  trigger,
  align = "start",
  side = "bottom",
  className,
}: MemoryFolderPickerProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const current = findFolder(folders, value);
  const none = noneLabel ?? t("memory.folders.none");

  const choose = (folderId: string | null) => {
    setOpen(false);
    if (folderId !== value) onChange(folderId);
  };

  const option = (folderId: string | null, label: string, folder?: MemoryFolderView) => (
    <Button
      key={folderId ?? "none"}
      variant="ghost"
      size="sm"
      aria-pressed={value === folderId}
      onClick={() => choose(folderId)}
      className={cn("min-h-10 w-full justify-start sm:min-h-8", folder?.parentId && "pl-7")}
    >
      <MemoryFolderIcon color={folder?.color} />
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      {value === folderId && <HugeiconsIcon icon={Tick02Icon} strokeWidth={1.6} aria-hidden />}
    </Button>
  );

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align={align}
      side={side}
      fitViewport
      className="w-60"
      trigger={
        trigger ?? (
          <Button type="button" variant="glass" size="sm" className={cn("max-w-full justify-start", className)}>
            <MemoryFolderIcon color={current?.color} />
            <span className="min-w-0 truncate">{current?.name ?? none}</span>
            <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={1.6} className="text-muted-foreground" aria-hidden />
          </Button>
        )
      }
    >
      <div role="listbox" aria-label={t("memory.folders.field")} className="flex flex-col gap-0.5">
        {option(null, none)}
        {orderFolders(folders).map((folder) => option(folder.id, folder.name, folder))}
      </div>
    </Popover>
  );
}
