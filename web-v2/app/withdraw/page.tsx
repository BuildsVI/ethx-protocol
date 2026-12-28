"use client";
import { useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/Card";
import { TabBar } from "@/components/TabBar";
import { AmountInput } from "@/components/AmountInput";
import { Disclosure } from "@/components/Disclosure";

type WithdrawTab = "sethr" | "ethx";

export default function WithdrawPage() {
  const [tab, setTab] = useState<WithdrawTab>("sethr");
  const [amount, setAmount] = useState("");

  return (
    <div className="max-w-[900px] mx-auto px-6 pt-12 pb-section-y">
      <header className="mb-10">
        <div className="label mb-2">Withdraw</div>
        <h1 className="text-4xl md:text-5xl font-display font-medium text-ink-100 tracking-tight">
          Exit a position.
        </h1>
        <p className="mt-3 text-ink-300 max-w-xl">
          sETHR requires a 7-day cooldown then a finalize call. ETHX staking
          has no lock — unstake is immediate, with rewards claimable in the
          same tx.
        </p>
      </header>

      <div className="mb-6">
        <TabBar
          value={tab}
          onChange={setTab}
          tabs={[
            { key: "sethr", label: "Withdraw sETHR", sub: "7-day cooldown" },
            { key: "ethx",  label: "Unstake ETHX",   sub: "Immediate"     },
          ]}
        />
      </div>

      {tab === "sethr" ? (
        <SethrWithdraw amount={amount} setAmount={setAmount} />
      ) : (
        <EthxUnstake amount={amount} setAmount={setAmount} />
      )}
    </div>
  );
}

function SethrWithdraw({ amount, setAmount }: { amount: string; setAmount: (v: string) => void }) {
  return (
    <>
      <Card>
        <CardHeader
          eyebrow="sETHR vault"
          title="Schedule a withdrawal"
          action={<span className="pill-senior">Senior</span>}
        />
        <CardBody className="pt-0">
          <AmountInput
            value={amount} onChange={setAmount}
            asset="sETHR" balance="0.0000" onMax={() => setAmount("0")}
          />
          <div className="mt-4 grid grid-cols-3 gap-px bg-white/[0.06] rounded-lg overflow-hidden">
            <Field label="Cooldown" value="7 days" />
            <Field label="Receivable" value="— WETH" />
            <Field label="Ready at" value="—" />
          </div>
          <button className="btn-primary w-full mt-6 h-12 text-base" type="button">
            Connect wallet
          </button>
        </CardBody>
      </Card>

      <div className="mt-6">
        <Disclosure variant="info" title="Two-step withdrawal">
          You first <strong>request</strong> a withdrawal (locks the shares).
          After the 7-day cooldown elapses, you call <strong>finalize</strong>
          to receive the WETH. The cooldown gives the protocol time to
          rebalance from adapters during stress.
        </Disclosure>
      </div>
    </>
  );
}

function EthxUnstake({ amount, setAmount }: { amount: string; setAmount: (v: string) => void }) {
  return (
    <>
      <Card>
        <CardHeader
          eyebrow="ETHX staking"
          title="Unstake immediately"
          action={<span className="pill-junior">Junior</span>}
        />
        <CardBody className="pt-0">
          <AmountInput
            value={amount} onChange={setAmount}
            asset="ETHX (staked)" balance="0.0000" onMax={() => setAmount("0")}
          />
          <div className="mt-4 grid grid-cols-3 gap-px bg-white/[0.06] rounded-lg overflow-hidden">
            <Field label="You receive" value="— ETHX" />
            <Field label="Pending rewards" value="— WETH" />
            <Field label="Claim with unstake" value="Yes" />
          </div>
          <button className="btn-primary w-full mt-6 h-12 text-base" type="button">
            Connect wallet
          </button>
        </CardBody>
      </Card>

      <div className="mt-6">
        <Disclosure variant="info" title="Want to convert back to WETH?">
          Unstake first (returns liquid ETHX), then sell on the V3 pool.
          There is no protocol-side ETHX → WETH redemption; ETHX is equity,
          its market price floats with junior NAV.
        </Disclosure>
      </div>
    </>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="bg-ink-800 px-4 py-3">
      <div className="label">{label}</div>
      <div className="mt-1 text-sm font-mono tabular text-ink-100">{value}</div>
    </div>
  );
}
