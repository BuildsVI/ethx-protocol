"use client";

import { useChainId, useReadContract } from "wagmi";
import { formatEther } from "viem";
import { getAddresses } from "@/lib/addresses";
import { ETHRABI, SETHRABI, TreasuryABI, NAVOracleABI, PegControllerABI } from "@/lib/abis";

export default function AnalyticsPage() {
  const chainId = useChainId();
  let addrs;
  try { addrs = getAddresses(chainId); }
  catch { return <p className="text-yellow-400">Switch to Base to view analytics.</p>; }

  const ethrSupply  = useReadContract({ address: addrs.ETHR,  abi: ETHRABI,  functionName: "totalSupply" });
  const rv          = useReadContract({ address: addrs.ETHR,  abi: ETHRABI,  functionName: "redemptionValue" });
  const sSupply     = useReadContract({ address: addrs.sETHR, abi: SETHRABI, functionName: "totalSupply" });
  const sAssets     = useReadContract({ address: addrs.sETHR, abi: SETHRABI, functionName: "totalAssets" });
  const tcv         = useReadContract({ address: addrs.Treasury, abi: TreasuryABI, functionName: "totalCustodyValue" });
  const nav         = useReadContract({ address: addrs.NAVOracle, abi: NAVOracleABI, functionName: "nav" });
  const mNav        = useReadContract({ address: addrs.NAVOracle, abi: NAVOracleABI, functionName: "mNav" });
  const ethxUsd     = useReadContract({ address: addrs.NAVOracle, abi: NAVOracleABI, functionName: "ethxUsd" });
  const ethrUsd     = useReadContract({ address: addrs.NAVOracle, abi: NAVOracleABI, functionName: "ethrUsd" });
  const targetDiv   = useReadContract({ address: addrs.PegController, abi: PegControllerABI, functionName: "targetDividendBps" });
  const cap         = useReadContract({ address: addrs.PegController, abi: PegControllerABI, functionName: "dynamicCapBps" });

  const pps = sSupply.data && sAssets.data && (sSupply.data as bigint) > 0n
    ? Number((sAssets.data as bigint) * 10n ** 6n / (sSupply.data as bigint)) / 1e6
    : 1;

  return (
    <div>
      <h1 className="text-3xl font-bold mb-2">Protocol analytics</h1>
      <p className="text-sm text-neutral-400 mb-8">Live on-chain metrics.</p>

      <div className="grid md:grid-cols-3 gap-4">
        <Stat label="Treasury (TCV)" value={fmtWei(tcv.data, "$")} hint="Aave-deployed WETH + buffer reserves" />
        <Stat label="ETHR supply"    value={fmtWei(ethrSupply.data)} hint="Outstanding senior par-stable" />
        <Stat label="sETHR supply"   value={fmtWei(sSupply.data)} hint="Staked + auto-compounding" />

        <Stat label="Redemption Value (RV)" value={fmtWei(rv.data, "$", 4)} hint="ETHR ↦ USD redemption rate" />
        <Stat label="sETHR price/share"     value={pps.toFixed(4)} hint="ETHR per sETHR" />
        <Stat label="NAV per ETHX"          value={fmtWei(nav.data, "$", 4)} hint="Junior book value" />

        <Stat label="ETHX market price" value={fmtWei(ethxUsd.data, "$", 4)} hint="From oracle" />
        <Stat label="mNAV"              value={fmtWei(mNav.data, "×", 4)} hint="market / book; > 1 triggers ATM" />
        <Stat label="ETHR market price" value={fmtWei(ethrUsd.data, "$", 4)} hint="From oracle" />

        <Stat label="Target dividend" value={targetDiv.data ? `${(Number(targetDiv.data) / 100).toFixed(2)}%` : "—"} hint="Current APY rate" />
        <Stat label="Dynamic cap"     value={cap.data ? `${(Number(cap.data) / 100).toFixed(2)}%` : "—"} hint="Max sustainable APY this epoch" />
      </div>

      <div className="mt-10 text-xs text-neutral-500 leading-relaxed">
        Refresh interval: per-block. RV may drop below par if the Treasury underperforms and the
        ETHX buffer is exhausted. The dynamic cap = expected base yield + buffer cover; ATM
        income is excluded from the cap to keep yield sustainable.
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-panel p-5">
      <div className="text-xs text-neutral-500">{label}</div>
      <div className="text-2xl font-mono mt-2">{value}</div>
      {hint && <div className="text-xs text-neutral-600 mt-2">{hint}</div>}
    </div>
  );
}

function fmtWei(v: any, prefix: string = "", decimals = 2) {
  if (v === undefined || v === null) return "—";
  const n = Number(formatEther(v as bigint));
  return `${prefix}${n.toLocaleString(undefined, { maximumFractionDigits: decimals })}`;
}
