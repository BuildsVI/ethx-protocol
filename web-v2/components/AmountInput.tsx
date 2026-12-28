"use client";
import { cn } from "@/lib/cn";

export function AmountInput({
  value, onChange, asset = "WETH", balance, onMax, disabled, className,
}: {
  value: string;
  onChange: (v: string) => void;
  asset?: string;
  balance?: string;
  onMax?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("field", className)}>
      <div className="flex items-center justify-between mb-2.5">
        <span className="label">Amount</span>
        {balance !== undefined && (
          <span className="text-xs text-ink-400 font-mono tabular">
            Balance{" "}
            <button
              type="button"
              onClick={onMax}
              disabled={disabled}
              className="text-ink-200 hover:text-ink-100 underline-offset-2 hover:underline disabled:cursor-not-allowed"
            >
              {balance}
            </button>
          </span>
        )}
      </div>
      <div className="flex items-center gap-3">
        <input
          type="text"
          inputMode="decimal"
          placeholder="0.00"
          value={value}
          onChange={e => {
            const v = e.target.value.replace(/[^0-9.]/g, "");
            onChange(v);
          }}
          disabled={disabled}
          className="input-base text-3xl"
        />
        <span className="text-ink-300 text-sm font-mono px-3 h-9 inline-flex items-center rounded-md bg-white/[0.06] border border-white/[0.06] shrink-0">
          {asset}
        </span>
      </div>
    </div>
  );
}
