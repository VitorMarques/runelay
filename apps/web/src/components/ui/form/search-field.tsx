import { Search01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type ChangeEvent, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Input } from "./input";

const MAX_UNANSWERED = 8;

interface SearchFieldProps {
  value: string;
  onSearch: (value: string) => void;
  placeholder: string;
  delay?: number;
  className?: string;
  autoFocus?: boolean;
}

export function SearchField({ value, onSearch, placeholder, delay = 280, className, autoFocus }: SearchFieldProps) {
  const [draft, setDraft] = useState(value);
  const [current, setCurrent] = useState(value);
  const [sent, setSent] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const live = useRef<Pick<SearchFieldProps, "value" | "onSearch"> & { revision: number }>(null);

  if (value !== current) {
    const echo = sent.indexOf(value);
    setCurrent(value);
    setSent(echo < 0 ? [] : sent.slice(echo + 1));
    if (echo < 0) {
      setRevision(revision + 1);
      setDraft(value);
    }
  }

  const track = () => {
    live.current = { value, onSearch, revision };
    return () => {
      live.current = null;
    };
  };

  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    setDraft(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const latest = live.current;
      if (latest?.revision !== revision) return;
      const query = next.trim();
      setSent((previous) =>
        query === (previous.at(-1) ?? latest.value) ? previous : [...previous, query].slice(-MAX_UNANSWERED),
      );
      latest.onSearch(query);
    }, delay);
  };

  return (
    <div ref={track} className={cn("relative w-full", className)}>
      <HugeiconsIcon
        icon={Search01Icon}
        size={16}
        strokeWidth={1.6}
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        value={draft}
        onChange={change}
        placeholder={placeholder}
        aria-label={placeholder}
        autoFocus={autoFocus}
        className="h-11 pl-9 sm:h-9 [&::-webkit-search-cancel-button]:hidden"
      />
    </div>
  );
}
