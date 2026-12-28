"use client";
import { cn } from "@/lib/cn";

export function TabBar<T extends string>({
  value, onChange, tabs,
}: {
  value: T;
  onChange: (v: T) => void;
  tabs: { key: T; label: string; sub?: string; tone?: "senior" | "junior" | "neutral" }[];
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-white/[0.06] rounded-xl overflow-hidden">
      {tabs.map(t => {
        const active = value === t.key;
        return (
          <button
            key={t.key}
            type="button"
            onClick={() => onChange(t.key)}
            className={cn(
              "px-card-x py-4 text-left transition-colors duration-DEFAULT ease-smooth",
              active ? "bg-ink-700" : "bg-ink-800 hover:bg-ink-700/60"
            )}
          >
            <div className={cn(
              "text-sm font-medium",
              active ? "text-ink-100" : "text-ink-300"
            )}>{t.label}</div>
            {t.sub && (
              <div className="mt-0.5 text-xs text-ink-400 font-mono">{t.sub}</div>
            )}
          </button>
        );
      })}
    </div>
  );
}
