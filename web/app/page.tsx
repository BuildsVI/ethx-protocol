import Link from "next/link";

export default function Home() {
  return (
    <div className="space-y-12">
      {/* Hero */}
      <section className="text-center pt-12 pb-8">
        <h1 className="text-5xl font-bold tracking-tight">
          Par-stable yield, <span className="text-accent">ETH-native</span>.
        </h1>
        <p className="mt-4 text-lg text-neutral-400 max-w-2xl mx-auto">
          ETHR is a $1-target par-stable issued against an ETH treasury. Stake into sETHR to earn
          yield, or buy ETHX on Uniswap for equity exposure to the protocol.
        </p>
        <div className="mt-8 flex justify-center gap-4">
          <Link href="/earn"
            className="px-6 py-3 rounded-lg bg-accent text-black font-medium hover:opacity-90 transition">
            Start earning yield →
          </Link>
          <Link href="/docs"
            className="px-6 py-3 rounded-lg border border-border hover:border-accent transition">
            How it works
          </Link>
        </div>
      </section>

      {/* Three tokens explainer */}
      <section className="grid md:grid-cols-3 gap-4">
        <Card title="ETHR" subtitle="Senior · par-stable">
          The unit of account. Minted with WETH, redeemed at the Redemption Value. Holding ETHR
          alone is par exposure, like USDC. <em>No yield until staked.</em>
        </Card>
        <Card title="sETHR" subtitle="Senior staked · earns yield">
          ERC-4626 vault over ETHR. Yield drops here with linear vesting. Price-per-share grows.
          7-day cooldown to exit. <em>This is what holds your earning position.</em>
        </Card>
        <Card title="ETHX" subtitle="Junior · equity">
          Tradeable on Uniswap V3. Captures upside via the mNAV mechanism. Absorbs first losses
          if Treasury underperforms. <em>For speculators, not yield-seekers.</em>
        </Card>
      </section>

      {/* Risk strip */}
      <section className="rounded-lg border border-border bg-panel p-6 text-sm text-neutral-300">
        <h3 className="font-medium mb-2">Honest disclosures</h3>
        <ul className="list-disc list-inside space-y-1 text-neutral-400">
          <li>ETHR targets par. It is not par-guaranteed. The Redemption Value floats with Treasury performance.</li>
          <li>ETHX (junior) absorbs losses first. ETHR (senior) holders are protected until ETHX is exhausted.</li>
          <li>Yield distribution is capped by base Treasury yield + Buffer cover; ATM income is excluded by design.</li>
          <li>Multisig governance with guardian pause.</li>
        </ul>
      </section>
    </div>
  );
}

function Card({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-panel p-6 hover:border-accent transition">
      <div className="text-xl font-bold">{title}</div>
      <div className="text-xs text-neutral-500 mt-1">{subtitle}</div>
      <p className="mt-4 text-sm text-neutral-300 leading-relaxed">{children}</p>
    </div>
  );
}
