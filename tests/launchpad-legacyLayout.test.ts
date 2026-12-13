import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { decodeCurve } from "@/app/lib/launchpad/program/curve-layout";
import { graduationProgress, spotPriceSol } from "@/app/lib/launchpad/program/quote";
import { mintSuffixOf } from "@/app/lib/launchpad/grind";

/**
 * Regression: the one real pre-upgrade launch must be visible.
 *
 * Fixture = the REAL bytes of curve account
 * DkWzqwDR3a8Q9W9t1jhBPTBLa84tcG4XxvTZXnmVWeXS, captured from mainnet
 * (finalized) on 2026-12-12. It is a 408-byte LEGACY-layout account
 * created 2026-12-10 under the pre-upgrade ELF — the account the
 * production stack hides by reading only 536 B accounts. On-chain data
 * is public; the values asserted below are the account's actual fields
 * at capture time.
 */
const CURVE = "DkWzqwDR3a8Q9W9t1jhBPTBLa84tcG4XxvTZXnmVWeXS";
const FIXTURE_B64 =
  "VoW1Pz826aKH5lT+8eDHe2osqMO6z8bEws+AYpqPVGLIYk9XzbRECHdmg8WHUozGK1HxYpsGeyUfgGxFvftm7/VrWgiQzwMAgEK8" +
  "/AYAAAD120hlK40DAICWmAAAAAAAAIDGpH6NAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" +
  "AAAAAAAAAAAAAAAAAAAAAAAAzDaY6GPA4myUT9j439aXhTI7/GJ/FYO048JJvYwhNvexSpWUo2kUIXcAIy2sKhxfUDfw8ts3DbMl" +
  "P8ICgiiGyf4AAAAAAAAAALygZQEAAAAA4fUFAAAAAAASZcoTAAAAaA8VAAAAAACAsuYOAAAAAF4ED/v2kclKAG7fVQ243WReV5Y4" +
  "nEU3yFM303zftVUxAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" +
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("legacy 408-byte curve (real mainnet account)", () => {
  const bytes = new Uint8Array(Buffer.from(FIXTURE_B64, "base64"));
  const c = decodeCurve(new PublicKey(CURVE), bytes);

  it("fixture is exactly 408 bytes and decodes as legacy", () => {
    expect(bytes.length).toBe(408);
    expect(c.legacy).toBe(true);
  });

  it("decodes the real mint, creator and reserves", () => {
    expect(c.mint.toBase58()).toBe("6pkKDRS4qCpjoiJS2FcZuaRATCZmrEWibSDKjNPbL5yB");
    expect(c.creator.toBase58()).toBe("EVDV9jkJx3E7U2vfsZkKdYjKv7TFBZGUv7ekZQdjnJCe");
    expect(c.vt).toBe(1072642452515829n);
    expect(c.vs).toBe(30010000000n); // 30 SOL virtual + 0.01 SOL real buy
    expect(c.rt).toBe(999642452515829n);
    expect(c.rs).toBe(10000000n); // 0.01 SOL raised
    expect(c.total).toBe(1000000000000000n);
    expect(c.grad).toBe(85000000000n);
    expect(c.complete).toBe(false);
    expect(c.status).toBe("active");
    expect(c.custody.toBase58()).toBe("EkATUZWWyDxU466e2eUJ6nsz6idd8fYNtD6xpFdomHx2");
  });

  it("derives live price and graduation progress from the real fields", () => {
    expect(spotPriceSol(c.vs, c.vt)).toBeCloseTo(2.7977635911773816e-8, 18);
    expect(graduationProgress(c.rs, c.grad)).toBeCloseTo(0.00011764705882352942, 15);
  });

  it("is NOT suffix-filtered: this mint ends in neither LEAN nor PQ, and nothing in the read path may hide it", () => {
    // The LEAN/PQ rule is a creation rule for new site launches. Display,
    // indexing and decoding must never filter on it — this mint (…L5yB)
    // is the proof case: it decodes and lists like any other curve.
    expect(mintSuffixOf(c.mint.toBase58())).toBeNull();
    expect(c.mint.toBase58().endsWith("L5yB")).toBe(true);
  });
});
