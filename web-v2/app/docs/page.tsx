import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/Card";

const DOCS = [
  {
    section: "Architecture",
    items: [
      { href: "/docs/whitepaper", title: "Whitepaper",            sub: "Two-tranche design, waterfall semantics, on-chain accounting." },
      { href: "/docs/yield",      title: "Yield architecture",   sub: "How harvest + perf fee + LP fees route through the protocol." },
      { href: "/docs/reserve",    title: "Strategic reserve",     sub: "Immutable timelock vault modelled on MSTR/STRC." },
      { href: "/docs/fee-splitter", title: "FeeSplitter",         sub: "Permissionless 70/30 router for ETHX/WETH pool fees." },
    ],
  },
  {
    section: "Security",
    items: [
      { href: "/docs/security",   title: "Audit & disclosures",  sub: "Scope, current status, known limits." },
      { href: "/docs/risk",       title: "Risk model",            sub: "Senior pro-rata, junior first-loss, oracle assumptions." },
      { href: "/docs/lp-custody", title: "LP custody",            sub: "How the V3 position is held, locked, and emergency-recoverable." },
    ],
  },
  {
    section: "Operations",
    items: [
      { href: "/docs/governance", title: "Governance handbook",  sub: "Multisig procedures, proposal templates." },
      { href: "/docs/emergency",  title: "Emergency procedures", sub: "When and how the guardian can act." },
    ],
  },
];

export default function DocsIndex() {
  return (
    <div className="max-w-[1240px] mx-auto px-6 pt-12 pb-section-y">
      <header className="mb-12">
        <div className="label mb-2">Documentation</div>
        <h1 className="text-4xl md:text-5xl font-display font-medium text-ink-100 tracking-tight">
          Built to be read.
        </h1>
        <p className="mt-3 text-ink-300 max-w-2xl">
          Every contract, parameter, and operational procedure documented
          alongside the source. Designed so an auditor or a holder can
          reproduce the same understanding without reading our marketing.
        </p>
      </header>

      <div className="space-y-10">
        {DOCS.map(({ section, items }) => (
          <section key={section}>
            <h2 className="label mb-4">{section}</h2>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {items.map(it => (
                <Card key={it.href} hoverable>
                  <CardBody>
                    <h3 className="text-base font-medium text-ink-100">
                      <Link href={it.href as any} className="hover:underline">
                        {it.title}
                      </Link>
                    </h3>
                    <p className="mt-1.5 text-sm text-ink-400">{it.sub}</p>
                  </CardBody>
                </Card>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
