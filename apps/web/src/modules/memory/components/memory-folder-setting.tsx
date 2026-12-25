import type { ReactNode } from "react";

interface MemoryFolderSettingProps {
  label: string;
  hint?: string;
  children: ReactNode;
}

export function MemoryFolderSetting({ label, hint, children }: MemoryFolderSettingProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 sm:min-h-9">
        <span className="shrink-0 text-[13px] font-medium">{label}</span>
        {children}
      </div>
      {hint && <p className="-mt-1 pb-2 text-xs text-pretty text-muted-foreground">{hint}</p>}
    </div>
  );
}
