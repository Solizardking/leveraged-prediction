import { describe, expect, it, vi } from "vitest";

// The Ledger adapter's @ledgerhq/hw-transport ESM build cannot be loaded by
// plain Node (extensionless deep imports); it loads fine under the Next.js
// bundler used in production. Mock just that upstream module so the suite
// can verify OUR registration logic against the real other five adapters.
vi.mock("@solana/wallet-adapter-ledger", () => ({
  LedgerWalletAdapter: class {
    name = "Ledger";
    async signMessage(message: Uint8Array): Promise<Uint8Array> {
      return message;
    }
  },
}));

import {
  createWalletAdapters,
  EXPLICIT_WALLET_ADAPTER_NAMES,
} from "@/app/lib/auth/wallets";

describe("wallet adapter registration", () => {
  it("registers explicit adapters for all the major wallets", () => {
    const names = createWalletAdapters().map((adapter) => adapter.name);
    for (const expected of EXPLICIT_WALLET_ADAPTER_NAMES) {
      expect(names).toContain(expected);
    }
  });

  it("covers Phantom, Solflare, Backpack, Coinbase and Ledger", () => {
    expect(EXPLICIT_WALLET_ADAPTER_NAMES).toEqual([
      "Phantom",
      "Solflare",
      "Backpack",
      "Coinbase Wallet",
      "Ledger",
    ]);
  });

  it("registers each explicit adapter exactly once", () => {
    const names = createWalletAdapters().map((adapter) => adapter.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBe(EXPLICIT_WALLET_ADAPTER_NAMES.length);
  });

  it("every registered adapter supports message signing for SIWS", () => {
    // SIWS requires signMessage; every adapter in the set implements it.
    // In wallet-adapter-base the method lives on the SignMessageWalletAdapter
    // subtype, so narrow through it rather than the base Adapter type.
    for (const adapter of createWalletAdapters()) {
      const signer = adapter as { signMessage?: unknown };
      expect(typeof signer.signMessage, adapter.name).toBe("function");
    }
  });
});
