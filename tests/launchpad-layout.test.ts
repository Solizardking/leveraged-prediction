import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { decodeCurve, decodeGlobal, decodePosition } from "@/app/lib/launchpad/program/curve-layout";
import { TOTAL_SUPPLY, VIRTUAL_SOL, VIRTUAL_TOKEN } from "@/app/lib/launchpad/program/constants";

const putU64 = (d: Uint8Array, off: number, v: bigint) =>
  new DataView(d.buffer, d.byteOffset, d.byteLength).setBigUint64(off, v, true);
const putKey = (d: Uint8Array, off: number, k: Keypair) => d.set(k.publicKey.toBytes(), off);

describe("account layouts", () => {
  it("decodes a Global account", () => {
    const d = new Uint8Array(192);
    const auth = Keypair.generate(); const recip = Keypair.generate();
    putKey(d, 0, auth); putKey(d, 32, recip);
    putU64(d, 64, 6_000_000_000n); putU64(d, 72, 100_000_000n);
    putU64(d, 80, 85_000_000_000n); putU64(d, 88, 250_000_000n);
    const g = decodeGlobal(d);
    expect(g.authority.equals(auth.publicKey)).toBe(true);
    expect(g.graduationThreshold).toBe(85_000_000_000n);
    expect(g.migrationFee).toBe(6_000_000_000n);
  });

  it("decodes a fresh 536-byte curve (genesis state)", () => {
    const d = new Uint8Array(536);
    const mint = Keypair.generate(); const creator = Keypair.generate();
    putKey(d, 0, mint); putKey(d, 32, creator);
    putU64(d, 64, VIRTUAL_TOKEN); putU64(d, 72, VIRTUAL_SOL);
    putU64(d, 80, TOTAL_SUPPLY); putU64(d, 88, 0n); putU64(d, 96, TOTAL_SUPPLY);
    putU64(d, 120, 0n); putU64(d, 232, 255n); putU64(d, 256, 85_000_000_000n);
    const c = decodeCurve(Keypair.generate().publicKey, d);
    expect(c.mint.equals(mint.publicKey)).toBe(true);
    expect(c.status).toBe("active");
    expect(c.vt).toBe(VIRTUAL_TOKEN);
    expect(c.bump).toBe(255);
    expect(c.legacy).toBe(false);
  });

  it("decodes a legacy 408-byte curve without the venue pinning", () => {
    const d = new Uint8Array(408);
    putU64(d, 120, 2n);
    const c = decodeCurve(Keypair.generate().publicKey, d);
    expect(c.legacy).toBe(true);
    expect(c.status).toBe("settled");
    expect(c.global).toBeNull();
  });

  it("rejects wrong sizes", () => {
    expect(() => decodeCurve(Keypair.generate().publicKey, new Uint8Array(100))).toThrow();
    expect(() => decodeGlobal(new Uint8Array(100))).toThrow();
  });

  it("decodes a position", () => {
    const d = new Uint8Array(72);
    const curve = Keypair.generate(); const user = Keypair.generate();
    putKey(d, 0, curve); putKey(d, 32, user); putU64(d, 64, 123_456_789n);
    const p = decodePosition(Keypair.generate().publicKey, d);
    expect(p.balance).toBe(123_456_789n);
    expect(p.user.equals(user.publicKey)).toBe(true);
  });
});
