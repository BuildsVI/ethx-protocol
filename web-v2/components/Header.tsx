"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./Logo";
import { cn } from "@/lib/cn";

const NAV = [
  { href: "/earn",       label: "Earn"       },
  { href: "/mint",       label: "Mint / Redeem" },
  { href: "/withdraw",   label: "Withdraw"   },
  { href: "/stats",      label: "Stats"      },
  { href: "/governance", label: "Governance" },
  { href: "/docs",       label: "Docs"       },
];

export function Header() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-40 backdrop-blur bg-ink-900/70 border-b border-white/[0.06]">
      <div className="max-w-[1240px] mx-auto h-16 px-6 flex items-center justify-between">
        <Link href="/" className="flex items-center"><Logo /></Link>

        <nav className="hidden md:flex items-center gap-1">
          {NAV.map(item => {
            const active = path === item.href || path?.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "px-3 h-9 inline-flex items-center rounded-lg text-sm transition-colors duration-DEFAULT ease-smooth",
                  active ? "text-ink-100 bg-white/[0.06]" : "text-ink-400 hover:text-ink-100 hover:bg-white/[0.04]"
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <ConnectButton />
        </div>
      </div>
    </header>
  );
}

/** Placeholder ConnectButton. Replace with RainbowKit / wagmi v2 component
 *  once the providers are wired. Visual matches `.btn-primary` so the chrome
 *  is consistent before wallet integration. */
function ConnectButton() {
  return (
    <button className="btn-primary" type="button" aria-label="Connect wallet">
      <span className="hidden sm:inline">Connect Wallet</span>
      <span className="sm:hidden">Connect</span>
    </button>
  );
}
