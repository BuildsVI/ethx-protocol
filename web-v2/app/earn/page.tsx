"use client";
import { useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/Card";
import { Metric } from "@/components/Metric";
import { TabBar } from "@/components/TabBar";
import { AmountInput } from "@/components/AmountInput";
import { Disclosure } from "@/components/Disclosure";
import { StatRow } from "@/components/StatRow";

type EarnTab = "ethx" | "sethr";

export default function EarnPage() {
  const [tab, setTab] = useState<EarnTab>("ethx");

  return (
    <div className="max-w-[1240px] mx-auto px-6 pt-12 pb-section-y">
      <header className="mb-10">
        <div className="label mb-2">Earn</div>
        <h1 className="text-4xl md:text-5xl font-display font-medium text-ink-100 tracking-tight">
          Pick your tranche.
        </h1>
        <p className="mt-3 text-ink-300 max-w-2xl">
          Both products earn from the same WETH treasury. sETHR earns the
          senior dividend (lower, smoother). Staked ETHX earns the
          performance fee + LP fees (higher, first-loss).
        </p>
      </header>

      <div className="mb-6">
        <TabBar
          value={tab}
          onChange={setTab}
          tabs={[
            { key: "ethx",  label: "Stake ETHX",   sub: "Junior · higher yield" },
            { key: "sethr", label: "Deposit sETHR", sub: "Senior · smoother yield" },
          ]}
        />
      </div>

      {tab === "ethx" ? <EthxPanel /> : <SethrPanel />}

      <div className="mt-10 grid md:grid-cols-3 gap-4">
        <Card hoverable>
          <CardBody>
            <div className="label mb-2">Already staked?</div>
            <p className="text-sm text-ink-300">
              Manage your ETHX or sETHR positions, claim rewards, or schedule
              a withdrawal.
            </p>
            <a href="/withdraw" className="btn-ghost mt-3 px-0">Open withdrawals →</a>
          </CardBody>
        </Card>
        <Card hoverable>
          <CardBody>
            <div className="label mb-2">Where does the yield come from?</div>
            <p className="text-sm text-ink-300">
              Base yield from Aave v3 supply rates. Performance fee from
              harvests. LP fees from the ETHX/WETH 1% pool routed through
              FeeSplitter.
            </p>
            <a href="/docs/yield" className="btn-ghost mt-3 px-0">Yield architecture →</a>
          </CardBody>
        </Card>
        <Card hoverable>
          <CardBody>
            <div className="label mb-2">Reserve transparency</div>
            <p className="text-sm text-ink-300">
              The Strategic Reserve is on-chain, immutable, with timelocked
              proposals capped at 10% per execute. Watch live allocations.
            </p>
            <a href="/governance#reserve" className="btn-ghost mt-3 px-0">Open reserve →</a>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  ETHX panel (zap + stake)                                                  */
/* -------------------------------------------------------------------------- */

function EthxPanel() {
  const [amount, setAmount] = useState("");

  return (
    <div className="grid lg:grid-cols-[1fr_360px] gap-5">
      <Card>
        <CardHeader
          eyebrow="ETHX staking"
          title="Zap from WETH to staked ETHX"
          action={<span className="pill-junior">Junior</span>}
        />
        <CardBody className="pt-0">
          <AmountInput
            value={amount}
            onChange={setAmount}
            asset="WETH"
            balance="0.0000"
            onMax={() => setAmount("0")}
          />

          <div className="mt-4 grid grid-cols-3 gap-px bg-white/[0.06] rounded-lg overflow-hidden">
            <Quote label="You stake (est.)" value="— ETHX" />
            <Quote label="Slippage"         value="0.50%" />
            <Quote label="Min received"     value="— ETHX" />
          </div>

          <button className="btn-primary w-full mt-6 h-12 text-base" type="button">
            Connect wallet
          </button>

          <p className="mt-4 text-xs text-ink-500">
            Zapper swaps WETH → ETHX through the 1% Uniswap V3 pool, then
            stakes into ETHXStaking in the same transaction. Rewards accrue
            in WETH; claim anytime, no lock.
          </p>
        </CardBody>
      </Card>

      <div className="flex flex-col gap-4">
        <Card>
          <CardBody>
            <div className="label mb-1.5">Current APR</div>
            <Metric value="—%" tone="junior" size="default" unit="rewardRate · 7d" />
            <div className="h-px bg-white/[0.06] my-5" />
            <ul className="space-y-2.5 text-sm">
              <Row k="Reward token" v="WETH" />
              <Row k="Reward duration" v="7 days" />
              <Row k="Distributor" v="FeeSplitter + Treasury harvest" />
            </ul>
          </CardBody>
        </Card>

        <Disclosure variant="junior" title="First-loss exposure">
          Staked ETHX absorbs losses before ETHR. Past APR is not predictive;
          the rate falls if harvest yield drops or LP volume contracts.
        </Disclosure>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  sETHR panel (deposit)                                                     */
/* -------------------------------------------------------------------------- */

function SethrPanel() {
  const [amount, setAmount] = useState("");

  return (
    <div className="grid lg:grid-cols-[1fr_360px] gap-5">
      <Card>
        <CardHeader
          eyebrow="sETHR vault"
          title="Mint ETHR and wrap into sETHR"
          action={<span className="pill-senior">Senior</span>}
        />
        <CardBody className="pt-0">
          <AmountInput
            value={amount}
            onChange={setAmount}
            asset="WETH"
            balance="0.0000"
            onMax={() => setAmount("0")}
          />

          <div className="mt-4 grid grid-cols-3 gap-px bg-white/[0.06] rounded-lg overflow-hidden">
            <Quote label="ETHR minted"   value="—" />
            <Quote label="sETHR shares" value="—" />
            <Quote label="Cooldown"     value="7 days" />
          </div>

          <button className="btn-primary w-full mt-6 h-12 text-base" type="button">
            Connect wallet
          </button>

          <p className="mt-4 text-xs text-ink-500">
            ETHR mints at par against WETH (rate set by NAVOracle). Wrapping
            into sETHR is an ERC-4626 deposit. Yield accrues as share-price
            appreciation. Withdrawals have a 7-day cooldown.
          </p>
        </CardBody>
      </Card>

      <div className="flex flex-col gap-4">
        <Card>
          <CardBody>
            <div className="label mb-1.5">Current APY</div>
            <Metric value="—%" tone="senior" size="default" unit="harvest yield · net" />
            <div className="h-px bg-white/[0.06] my-5" />
            <ul className="space-y-2.5 text-sm">
              <Row k="Underlying" v="WETH (Aave v3)" />
              <Row k="Perf fee carved out" v="10% → ETHX" />
              <Row k="Withdrawal" v="7-day cooldown" />
            </ul>
          </CardBody>
        </Card>

        <Disclosure variant="senior" title="Par target, not par guarantee">
          ETHR redeems at $1 while treasury collateral &gt;= senior liabilities.
          In a drawdown the senior takes pro-rata losses. The sETHR cooldown
          gives the protocol time to rebalance during stress.
        </Disclosure>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  small primitives                                                          */
/* -------------------------------------------------------------------------- */

function Quote({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="bg-ink-800 px-4 py-3">
      <div className="label">{label}</div>
      <div className="mt-1 text-sm font-mono tabular text-ink-100">{value}</div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <li className="flex justify-between text-sm">
      <span className="text-ink-400">{k}</span>
      <span className="text-ink-200 font-mono tabular">{v}</span>
    </li>
  );
}
