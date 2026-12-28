import Link from "next/link";
import { Logo } from "./Logo";

export function Footer() {
  return (
    <footer className="mt-32 border-t border-white/[0.06]">
      <div className="max-w-[1240px] mx-auto px-6 py-12 grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-3 text-sm text-ink-400 max-w-xs">
            A two-tranche on-chain credit primitive. Senior par-stable, junior
            equity. WETH-backed.
          </p>
        </div>
        <FooterColumn title="Protocol">
          <FooterLink href="/earn">Earn</FooterLink>
          <FooterLink href="/mint">Mint / Redeem</FooterLink>
          <FooterLink href="/withdraw">Withdraw</FooterLink>
          <FooterLink href="/stats">Stats</FooterLink>
        </FooterColumn>
        <FooterColumn title="Governance">
          <FooterLink href="/governance">Proposals</FooterLink>
          <FooterLink href="/governance#timelock">Timelock</FooterLink>
          <FooterLink href="/governance#multisig">Multisig</FooterLink>
        </FooterColumn>
        <FooterColumn title="Resources">
          <FooterLink href="/docs">Documentation</FooterLink>
          <FooterLink href="/docs/whitepaper">Whitepaper</FooterLink>
          <FooterLink href="/docs/security">Security & audit</FooterLink>
          <FooterLink href="/docs/risk">Risk disclosures</FooterLink>
        </FooterColumn>
      </div>
      <div className="border-t border-white/[0.06]">
        <div className="max-w-[1240px] mx-auto px-6 py-5 flex flex-col sm:flex-row gap-2 justify-between text-xs text-ink-500">
          <span>© {new Date().getFullYear()} STRC On-chain. Smart contracts under BUSL-1.1.</span>
          <span className="font-mono">v1.0.0-rc</span>
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h4 className="label mb-3">{title}</h4>
      <ul className="flex flex-col gap-2">{children}</ul>
    </div>
  );
}
function FooterLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="text-sm text-ink-300 hover:text-ink-100 transition-colors">
        {children}
      </Link>
    </li>
  );
}
