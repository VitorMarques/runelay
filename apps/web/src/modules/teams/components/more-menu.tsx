import { MoreHorizontalIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/action/button";
import { ConfirmPopover } from "@/components/ui/overlay/confirm-popover";
import { DropdownMenu } from "@/components/ui/overlay/dropdown-menu";
import { DropdownMenuItem } from "@/components/ui/overlay/dropdown-menu-item";
import { Tooltip } from "@/components/ui/overlay/tooltip";
import { cn } from "@/lib/utils";

export interface MoreMenuItem {
  id: string;
  label: string;
  icon: IconSvgElement;
  destructive?: boolean;
  disabled?: boolean;
  hint?: string;
  onSelect?: () => void;
  confirm?: {
    title: string;
    description?: string;
    confirmLabel: string;
    onConfirm: () => unknown;
  };
}

interface MoreMenuProps {
  label: string;
  items: MoreMenuItem[];
  disabled?: boolean;
  className?: string;
}

export function MoreMenu({ label, items, disabled = false, className }: MoreMenuProps) {
  const [open, setOpen] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pendingRef = useRef<string | null>(null);
  const confirming = items.find((item) => item.id === confirmingId)?.confirm;

  if (items.length === 0) return null;

  return (
    <>
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        className="w-48"
        onCloseAutoFocus={(event) => {
          const pending = pendingRef.current;
          if (!pending) return;
          pendingRef.current = null;
          event.preventDefault();
          setConfirmingId(pending);
        }}
        trigger={
          <Button
            ref={triggerRef}
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
            className={cn("rounded-full focus-visible:ring-inset", className)}
          >
            <HugeiconsIcon icon={MoreHorizontalIcon} size={17} strokeWidth={1.6} />
          </Button>
        }
      >
        {items.map((item) => {
          const entry = (
            <DropdownMenuItem
              key={item.id}
              icon={item.icon}
              destructive={item.destructive}
              disabled={item.disabled}
              onSelect={() => {
                if (!item.confirm) {
                  item.onSelect?.();
                  return;
                }
                pendingRef.current = item.id;
                setOpen(false);
              }}
            >
              {item.label}
            </DropdownMenuItem>
          );
          if (!item.hint) return entry;
          return (
            <Tooltip key={item.id} content={item.hint} side="left" hideArrow>
              <span className="block">{entry}</span>
            </Tooltip>
          );
        })}
      </DropdownMenu>
      <ConfirmPopover
        open={Boolean(confirming)}
        onOpenChange={(next) => {
          if (!next) setConfirmingId(null);
        }}
        anchorRef={triggerRef}
        title={confirming?.title ?? ""}
        description={confirming?.description}
        confirmLabel={confirming?.confirmLabel ?? ""}
        onConfirm={() => confirming?.onConfirm()}
      />
    </>
  );
}
