import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/Card";
import { Metric } from "@/components/Metric";
import { StatRow } from "@/components/StatRow";
import { Disclosure } from "@/components/Disclosure";

export default function LandingPage() {
  return (
    <>
      {/* HERO --------------------------------------------------------- */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-hero-glow pointer-events-none" aria-hidden />
        <div className="relative max-w-[1240px] mx-auto px-6 pt-24 pb-24 md:pt-32 md:pb-32">
          <div className="flex flex-col gap-6 max-w-3xl">
            <div className="flex items-center gap-2">
              <span className="pill-neutral">v1 · WETH-backed · audited</span>
              <span className="pill-senior">par-stable</span>
              <span className="pill-junior">tokenized equity</span>
            </div>
            <h1 className="font-display font-medium text-hero text-ink-100">
              Senior par-stable.<br />
              <span className="text-ink-400">Junior tokenized equity.</span><br />
              One protocol, two tranches.
            </h1>
            <p className="text-lg md:text-xl text-ink-300 max-w-2xl leading-relaxed">
              STRC on-chain splits a WETH treasury into two complementary
              tokens. ETHR targets $1, sETHR compounds yield, ETHX captures
              the residual upside. Every flow on-chain, auditable, immutable
              once locked.
            </p>
            <div className="flex flex-wrap items-center gap-3 mt-2">
              <Link href="/earn" className="btn-primary">Open the app →</Link>
              <Link href="/docs" className="btn-secondary">Read the whitepaper</Link>
              <span className="text-xs text-ink-500 font-mono ml-1">
                BUSL-1.1
              </span>
            </div>
          </div>

          {/* TOP STATS */}
          <div className="mt-16">
            <StatRow items={[
              { label: "Total Value Locked",      value: <>$—<span className="text-ink-400 text-sm font-mono ml-2">live</span></> },
              { label: "ETHR Supply",             value: "—" },
              { label: "sETHR APY",               value: "—" },
              { label: "ETHX Staking APR",        value: "—" },
              { label: "Strategic Reserve",       value: "$—" },
              { label: "Peg deviation (24h)",     value: "±0.00%" },
            ].slice(0, 3)} />
          </div>
        </div>
      </section>

      {/* TWO TRANCHES SECTION ----------------------------------------- */}
      <section className="max-w-[1240px] mx-auto px-6 py-section-y">
        <div className="grid md:grid-cols-2 gap-5">
          <Card className="overflow-hidden">
            <div className="bg-card-sheen px-card-x py-8">
              <div className="pill-senior mb-4">Senior tranche</div>
              <h2 className="text-3xl font-display font-medium text-ink-100 tracking-tight">
                ETHR & sETHR
              </h2>
              <p className="text-ink-300 mt-3 leading-relaxed">
                ETHR is a WETH-backed par token targeting $1. Wrap it as sETHR
                to earn the protocol&apos;s base yield (Aave v3, expanding to
                more venues) while the senior claim sits ahead of ETHX.
              </p>
              <div className="mt-8 grid grid-cols-2 gap-6">
                <Metric label="ETHR target" value="$1.00"  tone="senior" />
                <Metric label="sETHR APY" value="—" tone="senior" />
              </div>
              <Link href="/mint" className="btn-secondary mt-8 w-fit">
                Mint ETHR / sETHR →
              </Link>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="bg-card-sheen px-card-x py-8">
              <div className="pill-junior mb-4">Junior tranche</div>
              <h2 className="text-3xl font-display font-medium text-ink-100 tracking-tight">
                ETHX
              </h2>
              <p className="text-ink-300 mt-3 leading-relaxed">
                ETHX is the residual equity of the treasury. Stake it to earn
                the performance fee on yield and the share of LP fees routed
                from the ETHX/WETH pool. Higher upside, first-loss exposure.
              </p>
              <div className="mt-8 grid grid-cols-2 gap-6">
                <Metric label="Staking APR"   value="—" tone="junior" />
                <Metric label="Reserve share" value="30%" tone="junior" />
              </div>
              <Link href="/earn" className="btn-secondary mt-8 w-fit">
                Stake ETHX →
              </Link>
            </div>
          </Card>
        </div>
      </section>

      {/* HOW IT WORKS -------------------------------------------------- */}
      <section className="max-w-[1240px] mx-auto px-6 pb-section-y">
        <div className="mb-12">
          <div className="label mb-3">How it works</div>
          <h2 className="text-3xl md:text-4xl font-display font-medium text-ink-100 max-w-2xl tracking-tight">
            One treasury, two claims, transparent waterfall.
          </h2>
        </div>
        <div className="grid md:grid-cols-3 gap-5">
          <HowCard
            n="01"
            title="Deposit WETH"
            body="Mint ETHR 1:1 with WETH at par. The treasury routes idle WETH to whitelisted yield adapters (Aave v3 in v1)."
          />
          <HowCard
            n="02"
            title="Yield splits two ways"
            body="On harvest, the perf fee (default 10%) goes to ETHX staking. The remainder pays the senior dividend via sETHR appreciation."
          />
          <HowCard
            n="03"
            title="LP fees feed the reserve"
            body="The ETHX/WETH Uniswap V3 pool fees route through FeeSplitter — 70% to ETHX staking, 30% to the StrategicReserve (timelocked, capped, immutable)."
          />
        </div>
      </section>

      {/* DISCLOSURES --------------------------------------------------- */}
      <section className="max-w-[1240px] mx-auto px-6 pb-section-y">
        <div className="grid md:grid-cols-2 gap-4">
          <Disclosure variant="senior" title="Senior tranche risk">
            ETHR <strong>targets</strong> $1, it does not guarantee it. If the
            treasury falls below the senior liabilities, redemption pays
            pro-rata. The senior takes the loss before ETHX is wiped, but it
            is not loss-free.
          </Disclosure>
          <Disclosure variant="junior" title="Junior tranche risk">
            ETHX absorbs first losses. In a treasury drawdown the junior NAV
            falls to zero before ETHR is touched. Upside is the performance
            fee + LP fees minus realized losses.
          </Disclosure>
        </div>
        <div className="mt-4">
          <Disclosure variant="warning" title="LP custody disclosure">
            The Uniswap V3 position is custodied by <strong>LiquidityManager</strong>,
            an immutable, non-upgradeable contract. The emergency removal
            primitive is bounded by an on-chain deadline (<code>mustLockBy</code>,
            capped at 7 days from deploy) and an immutable recovery receiver.
            See the <Link href="/docs/security" className="underline">security page</Link> for
            current custody status.
          </Disclosure>
        </div>
      </section>
    </>
  );
}

function HowCard({ n, title, body }: { n: string; title: string; body: string }) {
  return (
    <Card hoverable>
      <CardBody>
        <div className="font-mono text-label text-ink-400">{n}</div>
        <h3 className="mt-3 text-lg font-medium text-ink-100">{title}</h3>
        <p className="mt-2 text-sm text-ink-300 leading-relaxed">{body}</p>
      </CardBody>
    </Card>
  );
}
