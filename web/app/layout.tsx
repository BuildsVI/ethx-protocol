import "./globals.css";
import type { Metadata } from "next";
import { Providers } from "./providers";
import Link from "next/link";
import { ConnectButton } from "@rainbow-me/rainbowkit";

export const metadata: Metadata = {
  title: "ETHR Protocol",
  description: "Par-stable ETH yield + equity tranche",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <header className="border-b border-border bg-panel">
            <nav className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
              <Link href="/" className="font-bold text-xl tracking-tight">
                ETHR<span className="text-accent">·</span>X
              </Link>
              <div className="flex items-center gap-6 text-sm">
                <Link href="/earn"      className="hover:text-accent transition">Earn</Link>
                <Link href="/redeem"    className="hover:text-accent transition">Redeem</Link>
                <Link href="/trade"     className="hover:text-accent transition">Trade ETHX</Link>
                <Link href="/analytics" className="hover:text-accent transition">Analytics</Link>
                <Link href="/docs"      className="hover:text-accent transition">Docs</Link>
                <ConnectButton showBalance={false} accountStatus="address" />
              </div>
            </nav>
          </header>
          <main className="max-w-6xl mx-auto px-6 py-10">{children}</main>
          <footer className="border-t border-border py-6 text-center text-xs text-neutral-500">
            Floating redemption value · ETHX absorbs first losses
          </footer>
        </Providers>
      </body>
    </html>
  );
}
