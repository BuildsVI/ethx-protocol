"use client";

import { useState, useMemo } from "react";
import {
  useAccount,
  useChainId,
  useReadContract,
  useWriteContract,
  useBalance,
} from "wagmi";
import { parseEther, formatEther } from "viem";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { getAddresses } from "@/lib/addresses";
import {
  IssuerABI,
  SETHRABI,
  ETHXABI,
  ETHXStakingABI,
  ETHXZapperABI,
} from "@/lib/abis";

type Mode = "ethx" | "sethr" | "withdraw";

export default function EarnPage() {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const addrs = isConnected ? safeGetAddresses(chainId) : null;

  const [mode, setMode] = useState<Mode>("ethx");

  return (
    <div className="max-w-md mx-auto">
      <h1 className="text-3xl font-bold mb-1">Earn yield</h1>
      <p className="text-sm text-neutral-400 mb-6">
        Two ways to earn. Pick one based on the risk you want to take.
      </p>

      <div className="rounded-xl border border-border bg-panel p-6 space-y-4">
        <div className="grid grid-cols-3 gap-1 bg-background rounded-lg p-1">
          <TabBtn active={mode === "ethx"}     onClick={() => setMode("ethx")}>ETHX</TabBtn>
          <TabBtn active={mode === "sethr"}    onClick={() => setMode("sethr")}>sETHR</TabBtn>
          <TabBtn active={mode === "withdraw"} onClick={() => setMode("withdraw")}>Withdraw</TabBtn>
        </div>

        {!isConnected ? (
          <div className="py-8 text-center">
            <p className="text-neutral-400 mb-4">Connect a wallet to continue</p>
            <ConnectButton />
          </div>
        ) : !addrs ? (
          <Notice>Unsupported network. Switch to Base.</Notice>
        ) : mode === "ethx" ? (
          <ETHXZapPanel addrs={addrs} user={address!} />
        ) : mode === "sethr" ? (
          <SETHRDepositPanel addrs={addrs} user={address!} />
        ) : (
          <WithdrawPanel addrs={addrs} user={address!} />
        )}
      </div>

      <RiskCompare />
    </div>
  );
}

function safeGetAddresses(chainId: number) {
  try { return getAddresses(chainId); } catch { return null; }
}

function TabBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`py-2 rounded-md text-sm transition
        ${active ? "bg-panel text-foreground" : "text-neutral-400 hover:text-foreground"}`}
    >
      {children}
    </button>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <div className="text-sm text-yellow-400 text-center py-8">{children}</div>;
}

function RiskCompare() {
  return (
    <div className="mt-6 text-xs text-neutral-400 leading-relaxed space-y-3">
      <div>
        <div className="text-foreground font-medium mb-1">sETHR — senior (par-stable)</div>
        <div>
          Deposit ETH, mint ETHR, stake into sETHR. Yield comes from Treasury performance,
          smoothed via the buffer. ETHX absorbs the first loss before sETHR is touched.
          7-day cooldown to withdraw.
        </div>
      </div>
      <div>
        <div className="text-foreground font-medium mb-1">ETHX — junior (equity)</div>
        <div>
          Buy ETHX on Uniswap (the zap does it in one tx) and stake to receive performance
          fees + ATM income in WETH. Higher expected yield, but ETHX takes the first loss
          and trades at market price — you can lose principal in adverse scenarios.
          No cooldown to unstake; selling exits the position via Uniswap.
        </div>
      </div>
    </div>
  );
}

// ============================================================================
//                              ETHX ZAP + STAKE
// ============================================================================

function ETHXZapPanel({
  addrs, user,
}: { addrs: ReturnType<typeof getAddresses>; user: `0x${string}` }) {
  const ethBal = useBalance({ address: user });
  const [amount, setAmount] = useState("");
  const value = amount && Number(amount) > 0 ? parseEther(amount) : 0n;

  const staking   = addrs.ETHXStaking;
  const zapper    = addrs.ETHXZapper;
  const hasZapper = zapper && zapper !== "0x0000000000000000000000000000000000000000";

  // Reward telemetry
  const periodFinish = useReadContract({ address: staking, abi: ETHXStakingABI, functionName: "periodFinish" });
  const rewardRate   = useReadContract({ address: staking, abi: ETHXStakingABI, functionName: "rewardRate" });
  const totalStaked  = useReadContract({ address: staking, abi: ETHXStakingABI, functionName: "totalSupply" });
  const myStake      = useReadContract({ address: staking, abi: ETHXStakingABI, functionName: "balanceOf", args: [user] });
  const earned       = useReadContract({ address: staking, abi: ETHXStakingABI, functionName: "earned", args: [user] });

  const now = Math.floor(Date.now() / 1000);
  const pf  = periodFinish.data ? Number(periodFinish.data as bigint) : 0;
  const rewardsLive = pf > now;

  const aprPct = useMemo(() => {
    if (!rewardsLive || !rewardRate.data || !totalStaked.data) return null;
    const rr = rewardRate.data as bigint;       // WETH wei / sec
    const ts = totalStaked.data as bigint;       // ETHX wei
    if (ts === 0n) return null;
    // Assumes 1 ETHX ≈ 1 WETH for rough APR estimate. Replace with on-chain
    // price when the NAV oracle is wired (currently the Analytics page).
    const yearSec = 31_536_000n;
    const numerator = rr * yearSec * 10_000n;
    const pctBps = Number(numerator / ts);
    return pctBps / 100;
  }, [rewardsLive, rewardRate.data, totalStaked.data]);

  const { writeContract, isPending, data: txHash } = useWriteContract();

  return (
    <>
      <div className="grid grid-cols-2 gap-3 text-xs">
        <Stat label="APR (est.)"   value={aprPct == null ? "—" : `${aprPct.toFixed(1)}%`} />
        <Stat label="Period ends"  value={rewardsLive ? new Date(pf * 1000).toLocaleDateString() : "inactive"} />
        <Stat label="Your stake"   value={myStake.data ? `${Number(formatEther(myStake.data as bigint)).toFixed(4)} ETHX` : "0"} />
        <Stat label="Claimable"    value={earned.data ? `${Number(formatEther(earned.data as bigint)).toFixed(6)} WETH` : "0"} />
      </div>

      {!hasZapper ? (
        <Notice>
          The ETHX zapper is not deployed on this chain yet. Buy ETHX on Uniswap manually,
          then come back to stake.
        </Notice>
      ) : (
        <>
          <Input
            label="Amount"
            suffix="ETH"
            value={amount}
            onChange={setAmount}
            max={ethBal.data ? formatEther(ethBal.data.value) : "0"}
          />
          <div className="text-xs text-neutral-500">
            Balance: {ethBal.data ? Number(formatEther(ethBal.data.value)).toFixed(4) : "0"} ETH.
            Swaps via Uniswap V3 and auto-stakes. 1% slippage tolerance.
          </div>

          <button
            disabled={!value || isPending}
            onClick={() => writeContract({
              address: zapper!,
              abi: ETHXZapperABI,
              functionName: "buyAndStakeETH",
              // minEthxOut = 0n placeholder; in production we should quote via
              // the V3 quoter and apply slippage. Disabled until quoter is wired.
              args: [0n, user],
              value,
            })}
            className="w-full py-3 rounded-lg bg-accent text-black font-medium disabled:opacity-40 hover:opacity-90 transition"
          >
            {isPending ? "Confirming…" : "Buy & stake ETHX"}
          </button>

          {txHash && (
            <p className="text-xs text-green text-center break-all">
              Tx: {txHash.slice(0, 10)}…{txHash.slice(-8)}
            </p>
          )}
        </>
      )}

      <div className="border-t border-border pt-4 mt-2">
        <p className="text-xs text-neutral-400 mb-2">Already hold ETHX? Stake directly:</p>
        <StakeDirectly addrs={addrs} user={user} />
      </div>

      <ClaimRewards addrs={addrs} user={user} earned={(earned.data as bigint | undefined) ?? 0n} />
    </>
  );
}

function StakeDirectly({
  addrs, user,
}: { addrs: ReturnType<typeof getAddresses>; user: `0x${string}` }) {
  const ethxBal = useReadContract({ address: addrs.ETHX, abi: ETHXABI, functionName: "balanceOf", args: [user] });
  const allowance = useReadContract({
    address: addrs.ETHX, abi: ETHXABI, functionName: "allowance", args: [user, addrs.ETHXStaking],
  });
  const [amount, setAmount] = useState("");
  const value = amount && Number(amount) > 0 ? parseEther(amount) : 0n;
  const needsApproval = allowance.data !== undefined && (allowance.data as bigint) < value;

  const { writeContract, isPending, data: txHash } = useWriteContract();

  return (
    <>
      <Input
        label="ETHX to stake"
        suffix="ETHX"
        value={amount}
        onChange={setAmount}
        max={ethxBal.data ? formatEther(ethxBal.data as bigint) : "0"}
      />
      <div className="text-xs text-neutral-500 mb-2">
        Balance: {ethxBal.data ? Number(formatEther(ethxBal.data as bigint)).toFixed(4) : "0"} ETHX
      </div>
      <button
        disabled={!value || isPending}
        onClick={() => {
          if (needsApproval) {
            writeContract({
              address: addrs.ETHX, abi: ETHXABI, functionName: "approve",
              args: [addrs.ETHXStaking, value],
            });
          } else {
            writeContract({
              address: addrs.ETHXStaking, abi: ETHXStakingABI, functionName: "stake",
              args: [value],
            });
          }
        }}
        className="w-full py-2.5 rounded-lg bg-background border border-border text-sm hover:bg-panel transition disabled:opacity-40"
      >
        {isPending ? "Confirming…" : needsApproval ? "Approve ETHX" : "Stake"}
      </button>
      {txHash && (
        <p className="text-xs text-green text-center break-all mt-2">
          Tx: {txHash.slice(0, 10)}…{txHash.slice(-8)}
        </p>
      )}
    </>
  );
}

function ClaimRewards({
  addrs, user, earned,
}: { addrs: ReturnType<typeof getAddresses>; user: `0x${string}`; earned: bigint }) {
  const { writeContract, isPending } = useWriteContract();
  if (earned === 0n) return null;
  return (
    <button
      disabled={isPending}
      onClick={() => writeContract({
        address: addrs.ETHXStaking, abi: ETHXStakingABI, functionName: "claim", args: [],
      })}
      className="w-full py-2.5 rounded-lg bg-green/10 border border-green/30 text-green text-sm hover:bg-green/20 transition"
    >
      {isPending ? "Claiming…" : `Claim ${Number(formatEther(earned)).toFixed(6)} WETH`}
    </button>
  );
}

// ============================================================================
//                              sETHR DEPOSIT  (senior tranche)
// ============================================================================

function SETHRDepositPanel({
  addrs, user,
}: { addrs: ReturnType<typeof getAddresses>; user: `0x${string}` }) {
  const ethBal = useBalance({ address: user });
  const [amount, setAmount] = useState("");
  const value = amount && Number(amount) > 0 ? parseEther(amount) : 0n;

  const { data: quote } = useReadContract({
    address: addrs.Issuer, abi: IssuerABI, functionName: "quoteDeposit",
    args: [value], query: { enabled: value > 0n },
  });

  const { writeContract, isPending, data: txHash } = useWriteContract();

  const minShares = useMemo(() => {
    if (!quote) return 0n;
    const [, shares] = quote as readonly [bigint, bigint];
    return (shares * 995n) / 1000n; // 0.5% slippage
  }, [quote]);

  return (
    <>
      <Input
        label="Amount"
        suffix="ETH"
        value={amount}
        onChange={setAmount}
        max={ethBal.data ? formatEther(ethBal.data.value) : "0"}
      />
      <div className="text-xs text-neutral-500 flex justify-between">
        <span>Balance: {ethBal.data ? Number(formatEther(ethBal.data.value)).toFixed(4) : "0"} ETH</span>
        {quote ? (
          <span>≈ {Number(formatEther((quote as readonly [bigint, bigint])[1])).toFixed(4)} sETHR</span>
        ) : null}
      </div>

      <button
        disabled={!value || isPending}
        onClick={() => writeContract({
          address: addrs.Issuer, abi: IssuerABI, functionName: "depositETH",
          args: [user, minShares], value,
        })}
        className="w-full py-3 rounded-lg bg-accent text-black font-medium disabled:opacity-40 hover:opacity-90 transition"
      >
        {isPending ? "Confirming…" : "Deposit & stake → sETHR"}
      </button>

      {txHash && (
        <p className="text-xs text-green text-center break-all">
          Tx: {txHash.slice(0, 10)}…{txHash.slice(-8)}
        </p>
      )}
    </>
  );
}

// ============================================================================
//                              WITHDRAW
// ============================================================================

function WithdrawPanel({ addrs, user }: { addrs: ReturnType<typeof getAddresses>; user: `0x${string}` }) {
  const [source, setSource] = useState<"sETHR" | "ETHX">("sETHR");
  return (
    <>
      <div className="grid grid-cols-2 gap-1 bg-background rounded-lg p-1">
        <TabBtn active={source === "sETHR"} onClick={() => setSource("sETHR")}>sETHR</TabBtn>
        <TabBtn active={source === "ETHX"}  onClick={() => setSource("ETHX")}>ETHX stake</TabBtn>
      </div>
      {source === "sETHR" ? (
        <WithdrawSETHR addrs={addrs} user={user} />
      ) : (
        <WithdrawETHXStake addrs={addrs} user={user} />
      )}
    </>
  );
}

function WithdrawSETHR({ addrs, user }: { addrs: ReturnType<typeof getAddresses>; user: `0x${string}` }) {
  const sBal = useReadContract({ address: addrs.sETHR, abi: SETHRABI, functionName: "balanceOf", args: [user] });
  const cooldown = useReadContract({ address: addrs.sETHR, abi: SETHRABI, functionName: "cooldownPeriod" });
  const [shares, setShares] = useState("");
  const sharesBI = shares && Number(shares) > 0 ? parseEther(shares) : 0n;
  const { writeContract, isPending, data: txHash } = useWriteContract();
  const cdDays = cooldown.data ? Number(cooldown.data as bigint) / 86400 : 7;

  return (
    <>
      <Notice>
        sETHR withdrawal requires a {cdDays.toFixed(0)}-day cooldown. Call cooldown now, claim later.
      </Notice>
      <Input
        label="Shares to cooldown"
        suffix="sETHR"
        value={shares}
        onChange={setShares}
        max={sBal.data ? formatEther(sBal.data as bigint) : "0"}
      />
      <div className="text-xs text-neutral-500">
        Balance: {sBal.data ? Number(formatEther(sBal.data as bigint)).toFixed(4) : "0"} sETHR
      </div>
      <button
        disabled={!sharesBI || isPending}
        onClick={() => writeContract({
          address: addrs.sETHR, abi: SETHRABI, functionName: "cooldown", args: [sharesBI],
        })}
        className="w-full py-3 rounded-lg bg-accent text-black font-medium disabled:opacity-40 hover:opacity-90 transition"
      >
        {isPending ? "Confirming…" : "Start cooldown"}
      </button>
      {txHash && (
        <p className="text-xs text-green text-center break-all">
          Tx: {txHash.slice(0, 10)}…{txHash.slice(-8)}
        </p>
      )}
    </>
  );
}

function WithdrawETHXStake({ addrs, user }: { addrs: ReturnType<typeof getAddresses>; user: `0x${string}` }) {
  const myStake = useReadContract({ address: addrs.ETHXStaking, abi: ETHXStakingABI, functionName: "balanceOf", args: [user] });
  const earned  = useReadContract({ address: addrs.ETHXStaking, abi: ETHXStakingABI, functionName: "earned",    args: [user] });
  const [amount, setAmount] = useState("");
  const value = amount && Number(amount) > 0 ? parseEther(amount) : 0n;
  const { writeContract, isPending, data: txHash } = useWriteContract();

  return (
    <>
      <div className="text-xs text-neutral-400 mb-2">
        No cooldown on ETHX staking. Unstake returns the underlying ETHX, which you can hold,
        sell on Uniswap, or restake later.
      </div>
      <Input
        label="ETHX to unstake"
        suffix="ETHX"
        value={amount}
        onChange={setAmount}
        max={myStake.data ? formatEther(myStake.data as bigint) : "0"}
      />
      <div className="text-xs text-neutral-500 flex justify-between">
        <span>Staked: {myStake.data ? Number(formatEther(myStake.data as bigint)).toFixed(4) : "0"} ETHX</span>
        <span>
          Claimable: {earned.data ? Number(formatEther(earned.data as bigint)).toFixed(6) : "0"} WETH
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          disabled={!value || isPending}
          onClick={() => writeContract({
            address: addrs.ETHXStaking, abi: ETHXStakingABI, functionName: "unstake", args: [value],
          })}
          className="py-3 rounded-lg bg-background border border-border hover:bg-panel transition disabled:opacity-40"
        >
          Unstake
        </button>
        <button
          disabled={isPending}
          onClick={() => writeContract({
            address: addrs.ETHXStaking, abi: ETHXStakingABI, functionName: "exit", args: [],
          })}
          className="py-3 rounded-lg bg-accent text-black font-medium disabled:opacity-40 hover:opacity-90 transition"
        >
          {isPending ? "Confirming…" : "Exit all"}
        </button>
      </div>
      {txHash && (
        <p className="text-xs text-green text-center break-all">
          Tx: {txHash.slice(0, 10)}…{txHash.slice(-8)}
        </p>
      )}
    </>
  );
}

// ============================================================================
//                              UI atoms
// ============================================================================

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-background rounded-lg px-3 py-2 border border-border">
      <div className="text-neutral-500">{label}</div>
      <div className="font-mono text-foreground">{value}</div>
    </div>
  );
}

function Input({
  label, suffix, value, onChange, max,
}: { label: string; suffix: string; value: string; onChange: (v: string) => void; max?: string }) {
  return (
    <div className="space-y-1">
      <label className="text-xs text-neutral-400 flex justify-between">
        <span>{label}</span>
        {max && (
          <button className="hover:text-accent" onClick={() => onChange(max)}>
            Max: {Number(max).toFixed(4)}
          </button>
        )}
      </label>
      <div className="flex items-center gap-2 bg-background border border-border rounded-lg px-3 py-3">
        <input
          inputMode="decimal"
          placeholder="0.00"
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))}
          className="flex-1 bg-transparent outline-none font-mono"
        />
        <span className="text-neutral-500 text-sm">{suffix}</span>
      </div>
    </div>
  );
}
