import { describe, expect, it } from "vitest";
import { summarizeFaucetClaims } from "@/app/lib/live/devnet-faucet";

describe("faucet claim status summary", () => {
  it("reports claims remaining under the first-100 cap", () => {
    expect(summarizeFaucetClaims(37n, false)).toEqual({
      totalClaims: 37,
      claimCap: 100,
      claimsRemaining: 63,
      alreadyClaimed: false,
    });
  });

  it("clamps at zero once the cap is reached or passed", () => {
    expect(summarizeFaucetClaims(100n, false).claimsRemaining).toBe(0);
    expect(summarizeFaucetClaims(150n, true).claimsRemaining).toBe(0);
  });

  it("keeps unknown reads null instead of inventing a count", () => {
    expect(summarizeFaucetClaims(null, null)).toEqual({
      totalClaims: null,
      claimCap: 100,
      claimsRemaining: null,
      alreadyClaimed: null,
    });
  });

  it("treats a missing stats account (0 claims) as a full tank", () => {
    expect(summarizeFaucetClaims(0n, false).claimsRemaining).toBe(100);
  });
});
