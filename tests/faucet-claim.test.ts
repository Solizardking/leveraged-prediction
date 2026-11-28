import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FaucetClaim, type FaucetClaimProps } from "@/app/components/faucet-claim";
import type { FaucetResult } from "@/app/hooks/use-devnet-faucet";

const baseProps: FaucetClaimProps = {
  walletAddress: "Wallet1111111111111111111111111111111111",
  targetSol: 0.1,
  targetUsdc: 100,
  claimCap: 100,
  claimsRemaining: 37,
  alreadyClaimed: false,
  phase: "idle",
  lastResult: null,
  error: null,
  onClaim: () => undefined,
  onConnect: () => undefined,
  onDismissClaim: () => undefined,
};

function claimResult(overrides: Partial<FaucetResult> = {}): FaucetResult {
  return {
    enabled: true,
    ok: true,
    targetSol: 0.1,
    targetUsdc: 100,
    balances: {
      sol: 0.1,
      baseUsdc: 100,
      erUsdc: 100,
      arenaUsdc: 100,
      totalUsdc: 100,
    },
    added: { sol: 0.1, usdc: 100 },
    signatures: { sol: "solSig", usdc: "usdcSig" },
    failures: { sol: null, usdc: null },
    errors: [],
    ...overrides,
  };
}

function render(props: Partial<FaucetClaimProps> = {}): string {
  return renderToStaticMarkup(createElement(FaucetClaim, { ...baseProps, ...props }));
}

describe("animated faucet claim", () => {
  it("offers the claim with the animated tap and claims remaining", () => {
    const html = render();
    expect(html).toContain("cfx m-idle");
    expect(html).toContain("CLAIMS LEFT");
    expect(html).toContain("37 of 100 claims left");
    expect(html).toContain("Claim $100.00 USDC + 0.10 SOL");
  });

  it("prompts a connect when no wallet is attached", () => {
    const html = render({ walletAddress: null });
    expect(html).toContain("Connect wallet to claim");
    expect(html).not.toContain("Claim $100.00");
  });

  it("shows the progress steps while claiming", () => {
    const html = render({ phase: "claiming" });
    expect(html).toContain("cfx m-pour");
    expect(html).toContain("Checking eligibility");
    expect(html).toContain("Minting test USDC");
    expect(html).toContain("Sending devnet SOL");
    expect(html).toContain("Opening the tap…");
  });

  it("celebrates a successful claim with amounts and the tx link", () => {
    const html = render({ phase: "success", lastResult: claimResult() });
    expect(html).toContain("You&#x27;re funded: $100.00 test USDC + 0.10 SOL");
    expect(html).toContain('href="https://solscan.io/tx/usdcSig?cluster=devnet"');
    expect(html).toContain("View transaction");
  });

  it("keeps the USDC win visible when only the SOL airdrop fails", () => {
    const html = render({
      phase: "partial",
      lastResult: claimResult({
        added: { sol: 0, usdc: 100 },
        failures: { sol: "airdrop rate limit", usdc: null },
      }),
    });
    expect(html).toContain("test USDC minted, but the devnet SOL airdrop failed");
    expect(html).toContain('href="https://faucet.solana.com/"');
  });

  it("shows the friendly you're-in state for a wallet that already claimed", () => {
    const html = render({ alreadyClaimed: true });
    expect(html).toContain("already claimed its starter funds");
    expect(html).not.toContain("Claim $100.00");
  });

  it("sputters dry when the first 100 claims are gone", () => {
    const html = render({ claimsRemaining: 0 });
    expect(html).toContain("cfx m-dry");
    expect(html).toContain("The first 100 claims are gone");
    expect(html).toContain("the tap has run dry");
    expect(html).not.toContain("Claim $100.00");
  });

  it("shows a plain error with a retry", () => {
    const html = render({
      phase: "error",
      error: "The first 100 faucet claims are gone — this wallet cannot claim",
    });
    expect(html).toContain("first 100 faucet claims are gone");
    expect(html).toContain("Try the claim again");
  });
});
