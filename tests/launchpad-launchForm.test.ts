import { describe, expect, it } from "vitest";
import {
  EMPTY_LAUNCH_FORM, hasAdvancedContent, launchCost, launchFormErrors, launchFormReady,
  type LaunchFormFields,
} from "@/app/lib/launchpad/launch-form";

const base: LaunchFormFields = { ...EMPTY_LAUNCH_FORM, name: "Lean Cat", symbol: "LCAT" };

describe("simplified launch form validation", () => {
  it("the minimum is name + ticker + an uploaded image", () => {
    expect(launchFormReady(base, true)).toBe(true);
    expect(launchFormErrors(base, true)).toEqual([]);
  });

  it("an image URL (advanced fold) also satisfies the image requirement", () => {
    const f = { ...base, imageUrl: "https://example.com/cat.png" };
    expect(launchFormReady(f, false)).toBe(true);
  });

  it("no image anywhere is the one blocking error", () => {
    expect(launchFormReady(base, false)).toBe(false);
    expect(launchFormErrors(base, false)).toContain("an image is required (upload or paste a URL)");
  });

  it("description and socials are never required", () => {
    const bare = { ...base };
    expect(bare.description).toBe("");
    expect(launchFormReady(bare, true)).toBe(true);
  });

  it("catches bad tickers and non-URL socials when the fold is used", () => {
    expect(launchFormErrors({ ...base, symbol: "L CAT" }, true).join(" ")).toMatch(/ticker/);
    expect(launchFormErrors({ ...base, symbol: "" }, true).join(" ")).toMatch(/ticker is required/);
    expect(launchFormErrors({ ...base, website: "notaurl" }, true)).toContain("website must be an http(s) URL");
    expect(launchFormErrors({ ...base, name: "" }, true)).toContain("name is required");
  });

  it("advanced fold content is detected so the fold stays open", () => {
    expect(hasAdvancedContent(base)).toBe(false);
    expect(hasAdvancedContent({ ...base, telegram: "https://t.me/x" })).toBe(true);
  });
});

describe("launch cost model", () => {
  it("total is the four account rents plus the network fee estimate", () => {
    const rent = { mint: 1_461_600, token: 2_039_280, curve: 4_500_000, metadata: 5_616_720 };
    const c = launchCost({ rent });
    expect(c.total).toBe(rent.mint + rent.token + rent.curve + rent.metadata + c.networkFeeEstimate);
    expect(c.networkFeeEstimate).toBeGreaterThan(0);
  });

  it("network fee estimate is overridable", () => {
    const c = launchCost({ rent: { mint: 1, token: 2, curve: 3, metadata: 4 }, networkFeeEstimateLamports: 50_000 });
    expect(c.total).toBe(50_010);
  });
});
