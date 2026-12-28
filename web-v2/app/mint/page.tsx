"use client";
import { useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/Card";
import { TabBar } from "@/components/TabBar";
import { AmountInput } from "@/components/AmountInput";
import { Disclosure } from "@/components/Disclosure";

type MintTab = "mint" | "redeem";

export default function MintPage() {
  const [tab, setTab] = useState<MintTab>("mint");
  const [amount, setAmount] = useState("");

  return (
    <div className="max-w-[900px] mx-auto px-6 pt-12 pb-section-y">
      <header className="mb-10">
        <div className="label mb-2">ETHR</div>
        <h1 className="text-4xl md:text-5xl font-display font-medium text-ink-100 tracking-tight">
          {tab === "mint" ? "Mint ETHR" : "Redeem ETHR"}
        </h1>
        <p className="mt-3 text-ink-300 max-w-xl">
          ETHR mints and redeems against the treasury at the NAVOracle rate.
          Mint is always 1:1 against $1; redeem pays par when collateralized
          and pro-rata otherwise.
        </p>
      </header>

      <div className="mb-6">
        <TabBar
          value={tab}
          onChange={setTab}
          tabs={[
            { key: "mint",   label: "Mint",   sub: "WETH → ETHR" },
            { key: "redeem", label: "Redeem", sub: "ETHR → WETH" },
          ]}
        />
      </div>

      <Card>
        <CardHeader
          eyebrow={tab === "mint" ? "Issue ETHR" : "Burn ETHR"}
          title={tab === "mint" ? "Deposit WETH" : "Return ETHR"}
          action={<span className="pill-senior">Senior</span>}
        />
        <CardBody className="pt-0">
          <AmountInput
            value={amount}
            onChange={setAmount}
            asset={tab === "mint" ? "WETH" : "ETHR"}
            balance="0.0000"
            onMax={() => setAmount("0")}
          />

          <div className="mt-4 grid grid-cols-3 gap-px bg-white/[0.06] rounded-lg overflow-hidden">
            <Field label={tab === "mint" ? "You receive" : "You receive"}
                   value={tab === "mint" ? "— ETHR" : "— WETH"} />
            <Field label="Oracle rate"   value="$— / ETH" />
            <Field label="Redemption value" value="$1.00" />
          </div>

          <button className="btn-primary w-full mt-6 h-12 text-base" type="button">
            Connect wallet
          </button>

          {tab === "mint" ? (
            <p className="mt-4 text-xs text-ink-500">
              Mint requires WETH (wrap ETH via the WETH contract first). ETHR
              tokens land in your wallet; wrap them into sETHR on the Earn
              page if you want yield.
            </p>
          ) : (
            <p className="mt-4 text-xs text-ink-500">
              Redemption pulls from idle WETH first; the Treasury auto-rebalances
              from adapters if needed. Large redemptions may revert if Aave
              utilization is high — try again or split into smaller chunks.
            </p>
          )}
        </CardBody>
      </Card>

      <div className="mt-6">
        <Disclosure variant="info" title="When does redemption pay below par?">
          When <code>totalCollateralValue × ETHUSD &lt; ETHR.totalSupply</code>.
          In that state the senior takes a pro-rata haircut — exactly the
          waterfall in the whitepaper. Live collateralization ratio is on
          the <a className="underline" href="/stats">stats page</a>.
        </Disclosure>
      </div>
    </div>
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
