import { describe, expect, it } from "vitest";
import {
  claimSteps,
  claimViewState,
  claimsRemainingLabel,
  solscanTxUrl,
  tankLevel,
  tapMode,
} from "@/app/components/faucet-claim-anim";

describe("faucet claim tank + tap", () => {
  it("scales the tank by claims remaining and clamps", () => {
    expect(tankLevel(100, 100)).toBe(1);
    expect(tankLevel(37, 100)).toBe(0.37);
    expect(tankLevel(0, 100)).toBe(0);
    expect(tankLevel(150, 100)).toBe(1);
    expect(tankLevel(null, 100)).toBe(0);
    expect(tankLevel(50, null)).toBe(0);
    expect(tankLevel(50, 0)).toBe(0);
  });

  it("pours while claiming, sputters when the cap is gone", () => {
    expect(tapMode({ pouring: true, full: true })).toBe("pour");
    expect(tapMode({ pouring: false, full: true })).toBe("dry");
    expect(tapMode({ pouring: false, full: false })).toBe("idle");
  });

  it("labels claims remaining", () => {
    expect(claimsRemainingLabel(37, 100)).toBe("37 of 100 claims left");
    expect(claimsRemainingLabel(1, 100)).toBe("1 of 100 claims left");
    expect(claimsRemainingLabel(0, 100)).toBe("The first 100 claims are gone");
    expect(claimsRemainingLabel(null, 100)).toBe("Checking claims…");
  });
});

describe("faucet claim view state", () => {
  const base = {
    connected: true,
    phase: "idle" as const,
    alreadyClaimed: false,
    claimsRemaining: 37,
  };

  it("asks for a wallet first", () => {
    expect(claimViewState({ ...base, connected: false })).toBe("connect");
  });

  it("shows the eligible claim by default", () => {
    expect(claimViewState(base)).toBe("eligible");
    expect(claimViewState({ ...base, alreadyClaimed: null, claimsRemaining: null })).toBe("eligible");
  });

  it("shows the receipt state once a wallet has claimed", () => {
    expect(claimViewState({ ...base, alreadyClaimed: true })).toBe("claimed");
  });

  it("shows the dry state when the cap is reached", () => {
    expect(claimViewState({ ...base, claimsRemaining: 0 })).toBe("full");
  });

  it("lets a finished claim outrank the polled status until dismissed", () => {
    expect(claimViewState({ ...base, phase: "success", alreadyClaimed: true })).toBe("success");
    expect(claimViewState({ ...base, phase: "partial", claimsRemaining: 0 })).toBe("partial");
    expect(claimViewState({ ...base, phase: "error", alreadyClaimed: true })).toBe("error");
    expect(claimViewState({ ...base, phase: "claiming", claimsRemaining: 0 })).toBe("claiming");
  });
});

describe("faucet claim steps", () => {
  it("advances the active step on elapsed time while claiming", () => {
    expect(claimSteps("claiming", 0, null).map((s) => s.state)).toEqual([
      "active",
      "pending",
      "pending",
    ]);
    expect(claimSteps("claiming", 2_000, null).map((s) => s.state)).toEqual([
      "complete",
      "active",
      "pending",
    ]);
    expect(claimSteps("claiming", 9_000, null).map((s) => s.state)).toEqual([
      "complete",
      "complete",
      "active",
    ]);
  });

  it("completes every step only on a real success", () => {
    const outcome = {
      added: { sol: 0.1, usdc: 100 },
      failures: { sol: null, usdc: null },
    };
    expect(claimSteps("success", 0, outcome).map((s) => s.state)).toEqual([
      "complete",
      "complete",
      "complete",
    ]);
    expect(claimSteps("idle", 9_000, null).map((s) => s.state)).toEqual([
      "pending",
      "pending",
      "pending",
    ]);
  });

  it("errors the SOL step on a SOL-only failure and the first step on refusal", () => {
    const partial = {
      added: { sol: 0, usdc: 100 },
      failures: { sol: "airdrop rate limit", usdc: null },
    };
    expect(claimSteps("partial", 0, partial).map((s) => s.state)).toEqual([
      "complete",
      "complete",
      "error",
    ]);
    expect(claimSteps("error", 0, null).map((s) => s.state)).toEqual([
      "error",
      "pending",
      "pending",
    ]);
  });

  it("builds devnet solscan links", () => {
    expect(solscanTxUrl("abc123")).toBe(
      "https://solscan.io/tx/abc123?cluster=devnet",
    );
  });
});
