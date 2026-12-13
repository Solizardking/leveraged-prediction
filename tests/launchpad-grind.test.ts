import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { assertMintSuffix, expectedTries, hasMintSuffix, mintSuffixOf } from "@/app/lib/launchpad/grind";
import { grindMintServerSide } from "@/app/lib/launchpad/server/grind";

describe("mint suffix rule", () => {
  it("accepts LEAN and PQ suffixes only", () => {
    expect(mintSuffixOf("8ecWbgT31izTh5zTDE5DpTh1zsmyoAVDovrAwtJLEAN")).toBe("LEAN");
    expect(mintSuffixOf("SomeMintAddressEndingInPQ")).toBe("PQ");
    expect(hasMintSuffix("8ecWbgT31izTh5zTDE5DpTh1zsmyoAVDovrAwtJvqc9J")).toBe(false); // the $TEST tape mint
    expect(hasMintSuffix("LEANjvg51cA2K9YjpgVQT5S8uPi8ZS7FAfz44EYfmKp")).toBe(false); // prefix is not a suffix
  });

  it("assertMintSuffix throws for non-suffixed mints", () => {
    expect(() => assertMintSuffix(Keypair.generate().publicKey)).toThrow(/must end in LEAN or PQ/);
  });

  it("expected tries follow 58^len", () => {
    expect(expectedTries("PQ")).toBe(3364);
    expect(expectedTries("LEAN")).toBe(58 ** 4);
  });

  it("server-side grinder returns a valid suffixed keypair", () => {
    const g = grindMintServerSide("PQ");
    expect(g.publicKey.endsWith("PQ")).toBe(true);
    expect(g.secretKey.length).toBe(64);
    const kp = Keypair.fromSecretKey(g.secretKey);
    expect(kp.publicKey.toBase58()).toBe(g.publicKey);
    expect(g.tries).toBeGreaterThan(0);
  });
});
