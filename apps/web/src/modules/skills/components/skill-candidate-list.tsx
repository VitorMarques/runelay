import type { GithubSkillCandidate } from "@runelay/shared";
import { useId } from "react";
import { Checkbox } from "@/components/ui/form/checkbox";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface SkillCandidateListProps {
  candidates: GithubSkillCandidate[];
  selected: ReadonlySet<string>;
  existing: ReadonlySet<string>;
  failures: ReadonlyMap<string, string>;
  disabled: boolean;
  onChange: (selected: ReadonlySet<string>) => void;
}

export function SkillCandidateList({
  candidates,
  selected,
  existing,
  failures,
  disabled,
  onChange,
}: SkillCandidateListProps) {
  const t = useT();
  const id = useId();
  const names = candidates.map(({ name }) => name);
  const repeated = new Set(names.filter((name, index) => names.indexOf(name) !== index));
  const all = selected.size === candidates.length;

  const toggle = (path: string, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(path);
    else next.delete(path);
    onChange(next);
  };

  return (
    <div className="overflow-hidden rounded-xl bg-muted/45">
      <label
        htmlFor={`${id}-all`}
        className="flex min-h-11 cursor-pointer items-center gap-3 px-3 text-[13px] font-medium transition-colors duration-200 hover:bg-muted/60"
      >
        <Checkbox
          id={`${id}-all`}
          label={t("skills.add.selectAll")}
          checked={all || (selected.size > 0 && "indeterminate")}
          disabled={disabled}
          onCheckedChange={() => onChange(new Set(all ? [] : candidates.map(({ path }) => path)))}
        />
        <span className="flex-1">{t("skills.add.selectAll")}</span>
        <span className="font-normal text-muted-foreground tabular-nums">
          {t("skills.add.selected", { count: selected.size, total: candidates.length })}
        </span>
      </label>
      <ul className="grid max-h-64 overflow-y-auto overscroll-contain px-1 pb-1 sm:grid-cols-2">
        {candidates.map(({ name, path }) => {
          const failure = failures.get(path);
          const label = repeated.has(name) ? path : name;
          return (
            <li key={path} className={cn("min-w-0", failure && "sm:col-span-2")}>
              <label
                htmlFor={`${id}-${path}`}
                title={path}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-[13px] transition-colors duration-200 hover:bg-muted sm:min-h-9"
              >
                <Checkbox
                  id={`${id}-${path}`}
                  label={label}
                  checked={selected.has(path)}
                  disabled={disabled}
                  onCheckedChange={(checked) => toggle(path, checked)}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{label}</span>
                  {failure && <span className="text-xs text-destructive">{failure}</span>}
                </span>
                {existing.has(path) && (
                  <span className="shrink-0 text-xs text-muted-foreground">{t("skills.add.exists")}</span>
                )}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
