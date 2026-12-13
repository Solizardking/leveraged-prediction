import { PublicKey } from "@solana/web3.js";
import { MINT_SUFFIXES, type MintSuffix } from "@/app/lib/launchpad/program/constants";

/**
 * The mint-suffix rule (dev order 2026-12-12, extended ~18:58 EST):
 * EVERY launch this app offers — native curve pools AND the pump.fun-venue
 * tape — must use a mint address ending in LEAN or PQ. Enforced at mint
 * generation (grinder only surfaces suffixed mints) and again at pre-sign
 * validation in every transaction-build path.
 */

export function mintSuffixOf(address: string): MintSuffix | null {
  for (const s of MINT_SUFFIXES) if (address.endsWith(s)) return s;
  return null;
}

export function hasMintSuffix(address: string | PublicKey): boolean {
  return mintSuffixOf(address.toString()) !== null;
}

/** Throws unless the mint ends in LEAN or PQ. Call before building any launch tx. */
export function assertMintSuffix(mint: PublicKey | string): void {
  const a = mint.toString();
  if (!hasMintSuffix(a)) {
    throw new Error(
      `Refusing to build a launch for mint ${a}: every launchpad launch mint must end in LEAN or PQ.`,
    );
  }
}

/** Expected grind attempts for a suffix: 58^len. */
export function expectedTries(suffix: string): number {
  return Math.pow(58, suffix.length);
}

export function describeExpectedTries(suffix: MintSuffix): string {
  const n = expectedTries(suffix);
  if (n >= 1_000_000) return `~${(n / 1_000_000).toFixed(1)}M tries on average`;
  if (n >= 1_000) return `~${(n / 1_000).toFixed(1)}K tries on average`;
  return `~${Math.round(n)} tries on average`;
}
