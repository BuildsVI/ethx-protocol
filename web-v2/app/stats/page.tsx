import { Card, CardBody, CardHeader } from "@/components/Card";
import { Metric } from "@/components/Metric";
import { StatRow } from "@/components/StatRow";
import { Disclosure } from "@/components/Disclosure";

export default function StatsPage() {
  return (
    <div className="max-w-[1240px] mx-auto px-6 pt-12 pb-section-y">
      <header className="mb-10">
        <div className="label mb-2">Protocol stats</div>
        <h1 className="text-4xl md:text-5xl font-display font-medium text-ink-100 tracking-tight">
          Live transparency.
        </h1>
        <p className="mt-3 text-ink-300 max-w-2xl">
          Every figure on this page reads directly from on-chain state. No
          off-chain caches, no aggregators. Refresh to re-fetch.
        </p>
      </header>

      <section className="mb-10">
        <h2 className="label mb-3">Treasury</h2>
        <StatRow items={[
          { label: "Total collateral (WETH)",   value: "—" },
          { label: "Senior liabilities (WETH)", value: "—" },
          { label: "Junior NAV (WETH)",         value: "—" },
        ]} />
      </section>

      <section className="mb-10 grid lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader eyebrow="ETHR" title="Senior token" action={<span className="pill-senior">par-stable</span>} />
          <CardBody className="pt-0 space-y-3">
            <Row k="Total supply"          v="—" />
            <Row k="Redemption value"      v="$—" />
            <Row k="Collateralization"     v="—%" />
            <Row k="Peg deviation (24h)"   v="—" />
            <Row k="sETHR APY (7d EMA)"    v="—%" />
          </CardBody>
        </Card>
        <Card>
          <CardHeader eyebrow="ETHX" title="Junior token" action={<span className="pill-junior">equity</span>} />
          <CardBody className="pt-0 space-y-3">
            <Row k="Total supply"          v="—" />
            <Row k="Staked %"              v="—%" />
            <Row k="Staking APR (active)"  v="—%" />
            <Row k="Reward period ends"    v="—" />
            <Row k="Pool TVL (V3 1%)"      v="—" />
          </CardBody>
        </Card>
      </section>

      <section className="mb-10">
        <h2 className="label mb-3">Yield routing</h2>
        <Card>
          <CardBody>
            <div className="grid sm:grid-cols-3 gap-6">
              <Metric label="Last harvest (gross)" value="—" unit="WETH" />
              <Metric label="Perf fee to ETHX"    value="—" unit="WETH" tone="junior" />
              <Metric label="To senior dividend"  value="—" unit="WETH" tone="senior" />
            </div>
            <div className="h-px bg-white/[0.06] my-6" />
            <div className="grid sm:grid-cols-3 gap-6">
              <Metric label="FeeSplitter 24h"      value="—" unit="WETH" />
              <Metric label="To staking (70%)"     value="—" unit="WETH" tone="junior" />
              <Metric label="To reserve (30%)"     value="—" unit="WETH" />
            </div>
          </CardBody>
        </Card>
      </section>

      <section className="mb-10">
        <h2 className="label mb-3">Strategic reserve</h2>
        <Card>
          <CardBody>
            <div className="grid sm:grid-cols-4 gap-6">
              <Metric label="WETH balance" value="—" />
              <Metric label="ETHX balance" value="—" />
              <Metric label="Execution delay" value="48h" />
              <Metric label="Per-execute cap" value="10%" />
            </div>
            <div className="h-px bg-white/[0.06] my-6" />
            <p className="text-sm text-ink-300">
              Queued proposals appear on the <a href="/governance" className="underline">governance page</a>.
              Anyone can call <code>expirePermissionless</code> on stale proposals after the grace
              window.
            </p>
          </CardBody>
        </Card>
      </section>

      <section className="mb-10">
        <h2 className="label mb-3">Liquidity</h2>
        <Card>
          <CardBody>
            <div className="grid sm:grid-cols-4 gap-6">
              <Metric label="V3 position TVL" value="—" />
              <Metric label="Position fees (7d)" value="—" />
              <Metric label="Locked until"      value="—" />
              <Metric label="Emergency window"  value="—" />
            </div>
            <Disclosure variant="warning" title="LP custody status" >
              The LiquidityManager has an immutable emergency-recovery
              primitive bounded by an on-chain <code>mustLockBy</code>
              deadline. Watch this section for the active state — once
              the deadline passes or <code>lockUntil</code> is called,
              recovery is permanently disabled.
            </Disclosure>
          </CardBody>
        </Card>
      </section>

      <Disclosure variant="info">
        Sources: Treasury, ETHR, ETHX, ETHXStaking, FeeSplitter, StrategicReserve,
        LiquidityManager — read via wagmi <code>useReadContract</code>. Block
        confirmations: 1 (Base). Live address book in <a className="underline" href="/docs">docs</a>.
      </Disclosure>
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-ink-400">{k}</span>
      <span className="text-ink-200 font-mono tabular">{v}</span>
    </div>
  );
}
