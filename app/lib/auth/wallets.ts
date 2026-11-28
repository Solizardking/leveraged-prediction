/**
 * Wallet adapter configuration for the Lever app.
 *
 * Discovery works in two layers, so a user with ANY standard Solana wallet
 * can connect and sign in:
 *
 * 1. Wallet Standard auto-discovery (primary): @solana/wallet-adapter-react
 *    automatically registers every wallet that announces itself through the
 *    Wallet Standard (`window.navigator.wallets`) — Phantom, Solflare,
 *    Backpack, Coinbase Wallet, Glow, Exodus, and any future standard wallet
 *    appear in the connect modal with no code changes here.
 *
 * 2. Explicit legacy adapters (this module): wallets/integrations that do
 *    not (fully) implement the Wallet Standard get a named adapter —
 *    Ledger (hardware, WebUSB/WebHID) and explicit entries for the majors
 *    so they are always listed even before their standard announcement
 *    lands. (Torus/Web3Auth and WalletConnect can be added the same way
 *    later; Wallet Standard discovery already covers wallets built on
 *    them that announce themselves.)
 *
 * No wallet is hard-required: the modal lists whatever is installed plus the
 * explicit adapters below, and SIWS sign-in only needs `signMessage`, which
 * every adapter here supports.
 */

import { WalletAdapterNetwork, type Adapter } from "@solana/wallet-adapter-base";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { BackpackWalletAdapter } from "@solana/wallet-adapter-backpack";
import { CoinbaseWalletAdapter } from "@solana/wallet-adapter-coinbase";
import { LedgerWalletAdapter } from "@solana/wallet-adapter-ledger";

/** Names of the explicit adapters, in modal order. Kept as data so tests can
 *  assert the supported set without instantiating wallet adapters. */
export const EXPLICIT_WALLET_ADAPTER_NAMES = [
  "Phantom",
  "Solflare",
  "Backpack",
  "Coinbase Wallet",
  "Ledger",
] as const;

/** This app runs on Solana devnet (see app/providers/solana-provider.tsx). */
export const WALLET_NETWORK = WalletAdapterNetwork.Devnet;

export function createWalletAdapters(): Adapter[] {
  return [
    new PhantomWalletAdapter(),
    new SolflareWalletAdapter({ network: WALLET_NETWORK }),
    new BackpackWalletAdapter(),
    new CoinbaseWalletAdapter(),
    new LedgerWalletAdapter(),
  ];
}
