import { Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { MEMORY_FOLDER_COLORS, type MemoryFolderColor } from "@runelay/shared";
import { ToggleGroup } from "radix-ui";
import { useState } from "react";
import { Popover } from "@/components/ui/overlay/popover";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { FOLDER_COLOR_LABEL, FOLDER_DOT_CLASS } from "@/modules/memory/constants/memory-folder.constants";

interface MemoryFolderColorPickerProps {
  value: MemoryFolderColor;
  onChange: (color: MemoryFolderColor) => void;
}

export function MemoryFolderColorPicker({ value, onChange }: MemoryFolderColorPickerProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const label = `${t("memory.folders.color")}: ${t(FOLDER_COLOR_LABEL[value])}`;

  const choose = (next: string) => {
    const color = MEMORY_FOLDER_COLORS.find((item) => item === next);
    if (color) onChange(color);
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          type="button"
          aria-label={label}
          title={label}
          className="flex size-11 shrink-0 items-center justify-center rounded-md bg-muted/60 outline-none transition-[background-color,box-shadow,scale] duration-200 hover:bg-muted active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring/30 sm:size-9 dark:bg-input/40 dark:hover:bg-input/60"
        >
          <span
            aria-hidden
            className={cn("size-4 rounded-full transition-colors duration-200", FOLDER_DOT_CLASS[value])}
          />
        </button>
      }
    >
      <ToggleGroup.Root
        type="single"
        value={value}
        onValueChange={choose}
        aria-label={t("memory.folders.color")}
        className="grid grid-cols-3 gap-0.5 outline-none"
      >
        {MEMORY_FOLDER_COLORS.map((color) => (
          <ToggleGroup.Item
            key={color}
            value={color}
            aria-label={t(FOLDER_COLOR_LABEL[color])}
            title={t(FOLDER_COLOR_LABEL[color])}
            className="flex size-11 items-center justify-center rounded-md outline-none transition-[background-color,scale] duration-200 hover:bg-foreground/5 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring/30 sm:size-9"
          >
            <span
              aria-hidden
              className={cn(
                "flex size-6 items-center justify-center rounded-full text-background sm:size-5",
                FOLDER_DOT_CLASS[color],
              )}
            >
              {color === value && <HugeiconsIcon icon={Tick02Icon} size={13} strokeWidth={2.6} />}
            </span>
          </ToggleGroup.Item>
        ))}
      </ToggleGroup.Root>
    </Popover>
  );
}
