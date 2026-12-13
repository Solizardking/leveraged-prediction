"use client";

import { useMemo, type ReactNode } from "react";
import { ConnectionProvider } from "@solana/wallet-adapter-react";
import { BrandMark } from "@/app/components/brand-mark";
import { RouteNav } from "@/app/components/route-nav";
import { useGameWallet } from "@/app/hooks/use-game-wallet";
import { RPC_URLS } from "@/app/lib/launchpad/program/rpc";
import { LaunchpadUiProvider } from "@/app/components/launchpad/ui";

/**
 * Launchpad shell — Lever's own page furniture (topbar, BrandMark,
 * RouteNav, wallet button via useGameWallet) around the launchpad pages.
 *
 * The Lever game runs on a MagicBlock devnet endpoint; the launchpad is a
 * mainnet surface, so it nests its own ConnectionProvider pointed at
 * mainnet (NEXT_PUBLIC_LAUNCHPAD_RPC_URL, else the keyless public
 * endpoints from the Curve RPC layer). The wallet itself comes from the
 * root SolanaProvider — same wallet, mainnet connection for Curve reads
 * and transaction building inside this subtree.
 */

function compactAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

export function LaunchpadShell({ children }: { children: ReactNode }) {
  const wallet = useGameWallet();
  const endpoint = useMemo(
    () => process.env.NEXT_PUBLIC_LAUNCHPAD_RPC_URL ?? RPC_URLS[0],
    [],
  );

  const walletLabel = wallet.address
    ? compactAddress(wallet.address)
    : wallet.available
      ? wallet.connecting
        ? "Connecting…"
        : "Connect wallet"
      : "Wallet not found";

  return (
    <ConnectionProvider endpoint={endpoint} config={{ commitment: "confirmed" }}>
      <LaunchpadUiProvider>
        <main className="app-shell lp-shell">
          <header className="topbar">
            <div className="brand-area">
              <BrandMark />
              <RouteNav active="launchpad" />
            </div>
            <div className="topbar-actions">
              <span className="lp-network-badge">Mainnet · Lean Curve</span>
              <button
                className="wallet"
                onClick={() => void wallet.connect()}
                disabled={wallet.connecting}
                type="button"
              >
                <span className={`dot ${wallet.address ? "is-connected" : ""}`} />
                <span className="wallet-label">{walletLabel}</span>
              </button>
            </div>
          </header>
          <div className="lp-body">{children}</div>
        </main>
      </LaunchpadUiProvider>
    </ConnectionProvider>
  );
}
