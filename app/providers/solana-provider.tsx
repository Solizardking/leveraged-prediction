"use client";

import "@/app/polyfills";
import { useMemo, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { createWalletAdapters } from "@/app/lib/auth/wallets";

const DEFAULT_BASE_RPC = "https://rpc.magicblock.app/devnet";

export function SolanaProvider({ children }: { children: ReactNode }) {
  const endpoint = useMemo(
    () => process.env.NEXT_PUBLIC_SOLANA_RPC_ENDPOINT ?? DEFAULT_BASE_RPC,
    [],
  );

  // Wallet discovery is two-layered (see app/lib/auth/wallets.ts):
  // Wallet Standard wallets announce themselves and are auto-registered by
  // WalletProvider, and the explicit adapters cover Ledger/Torus plus the
  // majors — any installed Solana wallet can connect and sign in.
  const wallets = useMemo(() => createWalletAdapters(), []);

  return (
    <ConnectionProvider endpoint={endpoint} config={{ commitment: "confirmed" }}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
