import { cn } from "@/lib/cn";

/**
 * Large numerical display used across the dashboard. Three sizes:
 *   xl = hero stats (~48px), default = section stats (~32px), sm = inline (~20px)
 */
export function Metric({
  value, label, unit, size = "default", delta, tone = "neutral", className,
}: {
  value: React.ReactNode;
  label?: string;
  unit?: string;
  size?: "xl" | "default" | "sm";
  delta?: { value: string; positive?: boolean };
  tone?: "neutral" | "senior" | "junior";
  className?: string;
}) {
  const sizeCls =
    size === "xl"      ? "text-metric-xl" :
    size === "default" ? "text-metric-lg" :
                          "text-metric";
  const toneCls =
    tone === "senior" ? "text-senior-400" :
    tone === "junior" ? "text-junior-400" :
                        "text-ink-100";
  return (
    <div className={className}>
      {label && <div className="label mb-1.5">{label}</div>}
      <div className="flex items-baseline gap-2">
        <span className={cn("font-display tabular", sizeCls, toneCls)}>{value}</span>
        {unit && <span className="text-ink-400 text-sm font-mono">{unit}</span>}
      </div>
      {delta && (
        <div className={cn(
          "mt-1 text-xs font-mono tabular",
          delta.positive ? "text-senior-400" : "text-danger-400"
        )}>
          {delta.positive ? "▲" : "▼"} {delta.value}
        </div>
      )}
    </div>
  );
}
