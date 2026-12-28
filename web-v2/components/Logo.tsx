import { cn } from "@/lib/cn";

/** Wordmark using monospace for a technical, restrained feel. */
export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2 select-none", className)}>
      <span aria-hidden className="relative inline-block w-6 h-6">
        <span className="absolute inset-0 rounded-md bg-gradient-to-br from-senior-500 to-accent-500 opacity-80" />
        <span className="absolute inset-[3px] rounded-[5px] bg-ink-900" />
        <span className="absolute inset-0 grid place-items-center text-[10px] font-bold text-senior-400">S</span>
      </span>
      <span className="font-mono text-sm tracking-[0.06em] text-ink-100">
        STRC<span className="text-ink-400">/onchain</span>
      </span>
    </div>
  );
}
