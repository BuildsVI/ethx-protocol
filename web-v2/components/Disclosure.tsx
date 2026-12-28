import { cn } from "@/lib/cn";

/** Honest risk-disclosure callout. Used wherever we show APR or LP details
 *  so the user is never one click from making a decision without seeing
 *  the trade-off. */
export function Disclosure({
  variant = "info", title, children,
}: {
  variant?: "info" | "warning" | "senior" | "junior";
  title?: string;
  children: React.ReactNode;
}) {
  const tone =
    variant === "warning" ? "border-warning-500/30 bg-warning-500/[0.06] text-warning-500" :
    variant === "senior"  ? "border-senior-500/30 bg-senior-500/[0.06] text-senior-400" :
    variant === "junior"  ? "border-junior-500/30 bg-junior-500/[0.06] text-junior-400" :
                            "border-white/10 bg-white/[0.04] text-ink-300";
  return (
    <div className={cn("rounded-lg border px-4 py-3 text-sm leading-relaxed", tone)}>
      {title && <div className="font-medium text-ink-100 mb-1">{title}</div>}
      <div className="text-ink-300 [&_strong]:text-ink-100">{children}</div>
    </div>
  );
}
