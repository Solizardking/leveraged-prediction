import { describe, expect, it } from "vitest";
import { applyBuy, applySell, graduationProgress, quoteBuy, quoteSell, settlementPlan, spotPriceSol } from "@/app/lib/launchpad/program/quote";
import { TOTAL_SUPPLY, VIRTUAL_SOL, VIRTUAL_TOKEN } from "@/app/lib/launchpad/program/constants";

describe("curve quote math (program parity)", () => {
  it("buy: constant-product with ceiling rounding favours the pool", () => {
    // 1 SOL into genesis reserves
    const out = quoteBuy(VIRTUAL_SOL, VIRTUAL_TOKEN, TOTAL_SUPPLY, 1_000_000_000n);
    // newVt = ceil(30e9 * 1073e12 / 31e9) = ceil(1038.387...e12)
    const expectedNewVt = (VIRTUAL_SOL * VIRTUAL_TOKEN + 31_000_000_000n - 1n) / 31_000_000_000n;
    expect(out).toBe(VIRTUAL_TOKEN - expectedNewVt);
    expect(out).toBeGreaterThan(0n);
    // invariant: vs*vt never decreases after the trade
    const newVs = VIRTUAL_SOL + 1_000_000_000n;
    const newVt = VIRTUAL_TOKEN - out;
    expect(newVs * newVt).toBeGreaterThanOrEqual(VIRTUAL_SOL * VIRTUAL_TOKEN);
  });

  it("buy is capped at real reserves", () => {
    const out = quoteBuy(VIRTUAL_SOL, VIRTUAL_TOKEN, 100n, 10_000_000_000_000n);
    expect(out).toBe(100n);
  });

  it("sell returns less than the symmetric buy (pool keeps the rounding)", () => {
    const solIn = 5_000_000_000n;
    const bought = quoteBuy(VIRTUAL_SOL, VIRTUAL_TOKEN, TOTAL_SUPPLY, solIn);
    const back = quoteSell(VIRTUAL_SOL + solIn, VIRTUAL_TOKEN - bought, bought);
    expect(back).toBeLessThanOrEqual(solIn);
    expect(back).toBeGreaterThan(solIn - 1_000_000n); // dust-level difference only
  });

  it("applyBuy/applySell move reserves like the program", () => {
    const g = { vs: VIRTUAL_SOL, vt: VIRTUAL_TOKEN, rs: 0n, rt: TOTAL_SUPPLY };
    const { out, next } = applyBuy(g, 2_000_000_000n);
    expect(next.rs).toBe(2_000_000_000n);
    expect(next.rt).toBe(TOTAL_SUPPLY - out);
    const s = applySell(next, out);
    expect(s.next.rt).toBe(TOTAL_SUPPLY);
    expect(s.next.rs).toBeLessThanOrEqual(2_000_000_000n);
  });

  it("spot price at genesis matches the virtual reserves", () => {
    const p = spotPriceSol(VIRTUAL_SOL, VIRTUAL_TOKEN);
    expect(p).toBeCloseTo(30 / 1_073_000_000, 12); // 30 SOL over 1.073B virtual tokens
  });

  it("graduation progress clamps at 1", () => {
    expect(graduationProgress(85_000_000_000n, 85_000_000_000n)).toBe(1);
    expect(graduationProgress(170_000_000_000n, 85_000_000_000n)).toBe(1);
    expect(graduationProgress(42_500_000_000n, 85_000_000_000n)).toBeCloseTo(0.5);
  });

  it("settlement plan mirrors the program's admissibility checks", () => {
    const base = { fee: 6_000_000_000n, minLiq: 100_000_000n, topup: 250_000_000n, rs: 85_000_000_000n, vs: 115_000_000_000n, vt: 200_000_000_000_000n, rt: 210_000_000_000_000n };
    const plan = settlementPlan(base);
    expect(plan).not.toBeNull();
    expect(plan!.solPool).toBe(79_000_000_000n);
    expect(plan!.tokPool).toBe((79_000_000_000n * base.vt) / base.vs);
    expect(settlementPlan({ ...base, fee: 100_000_000n })).toBeNull(); // fee < topup
    expect(settlementPlan({ ...base, rs: 5_000_000_000n })).toBeNull(); // rs < fee + minLiq
  });
});
