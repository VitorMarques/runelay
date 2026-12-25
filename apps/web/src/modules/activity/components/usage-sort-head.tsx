import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ActivityUsageSort } from "@runelay/shared";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface UsageSortHeadProps {
  column: ActivityUsageSort;
  sort: ActivityUsageSort;
  onSort: (sort: ActivityUsageSort) => void;
  hint?: ReactNode;
}

export function UsageSortHead({ column, sort, onSort, hint }: UsageSortHeadProps) {
  const t = useT();
  const active = column === sort;

  return (
    <th
      scope="col"
      aria-sort={active ? "descending" : undefined}
      className={cn(
        "group/sort relative flex min-h-8 items-center justify-end gap-1 font-medium whitespace-nowrap transition-colors duration-200 hover:text-foreground",
        active && "text-foreground",
      )}
    >
      <HugeiconsIcon
        icon={ArrowDown01Icon}
        size={14}
        strokeWidth={1.8}
        aria-hidden
        className={cn(
          "shrink-0 transition-opacity duration-200",
          !active && "opacity-0 group-hover/sort:opacity-50 group-has-[:focus-visible]/sort:opacity-50",
        )}
      />
      {hint}
      <button
        type="button"
        onClick={() => {
          if (!active) onSort(column);
        }}
        className="rounded-sm outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-2 focus-visible:ring-ring/30"
      >
        {t(`activity.usage.columns.${column}`)}
      </button>
    </th>
  );
}
