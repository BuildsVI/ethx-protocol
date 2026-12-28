// Numeric formatting helpers used across the dashboard. All number inputs
// are bigint where on-chain, or number where derived (APR, ratios).

export function fmtUSD(n: number, opts: { compact?: boolean; decimals?: number } = {}): string {
  const { compact = false, decimals = 2 } = opts;
  if (!isFinite(n)) return "—";
  if (compact) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      notation: "compact",
      maximumFractionDigits: 2,
    }).format(n);
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
}

export function fmtToken(n: number, symbol = "", decimals = 4): string {
  if (!isFinite(n)) return "—";
  const s = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
  return symbol ? `${s} ${symbol}` : s;
}

export function fmtPct(n: number, decimals = 2): string {
  if (!isFinite(n)) return "—";
  return `${n.toFixed(decimals)}%`;
}

export function fmtAddr(a?: string): string {
  if (!a) return "—";
  if (a.length < 12) return a;
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export function fmtCountdown(seconds: number): string {
  if (seconds <= 0) return "00h 00m 00s";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${pad(h)}h ${pad(m)}m ${pad(s)}s`;
}

export function bigintToFloat(value: bigint, decimals = 18): number {
  const div = 10n ** BigInt(decimals);
  const whole = value / div;
  const frac  = value % div;
  return Number(whole) + Number(frac) / Number(div);
}
