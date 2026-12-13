import { describe, expect, it } from "vitest";
import bs58 from "bs58";
import { Keypair, PublicKey } from "@solana/web3.js";
import { CURVE_PROGRAM_ID, GLOBAL_ADDRESS, Op } from "@/app/lib/launchpad/program/constants";
import { verifyCreateTx, type TransactionJson } from "@/app/lib/launchpad/server/verify-create";
import { registerConfirmedLaunch, type RegisterDeps } from "@/app/lib/launchpad/server/register-launch";
import type { CurveState } from "@/app/lib/launchpad/program/curve-layout";
import type { CoinRecord } from "@/app/lib/launchpad/server/store";

// A real PQ-suffixed mint address (ground once with the production
// grinder; hardcoded so this suite doesn't burn CPU re-grinding).
const mint = "3a5mpqkxkLu5sPsfPGWzRsxtAfN5EV4y9uQHmUiCJcPQ";
const curveKp = Keypair.generate();
const creatorKp = Keypair.generate();
const custody = Keypair.generate().publicKey.toBase58();
const custodyAuthority = Keypair.generate().publicKey.toBase58();
const SYSTEM = "11111111111111111111111111111111";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

/** Build a getTransaction-shaped object holding one CreateCurve instruction. */
function createTx(over: Partial<{ mint: string; curve: string; creator: string; op: number; programId: string; err: unknown }> = {}): TransactionJson {
  const keys = [
    over.creator ?? creatorKp.publicKey.toBase58(), // 0 fee payer / creator
    over.curve ?? curveKp.publicKey.toBase58(),     // 1
    GLOBAL_ADDRESS.toBase58(),                      // 2
    over.mint ?? mint,                              // 3
    custody,                                        // 4
    custodyAuthority,                               // 5
    SYSTEM,                                         // 6
    TOKEN,                                          // 7
    over.programId ?? CURVE_PROGRAM_ID.toBase58(),  // 8
  ];
  return {
    slot: 123,
    blockTime: 1_700_000_000,
    meta: { err: over.err ?? null },
    transaction: {
      signatures: ["sig"],
      message: {
        accountKeys: keys,
        instructions: [{
          programId: over.programId ?? CURVE_PROGRAM_ID.toBase58(),
          // CreateCurve order: [curve, global, creator, mint, custody, custodyAuthority, system, token]
          accounts: [1, 2, 0, 3, 4, 5, 6, 7],
          data: bs58.encode(Buffer.from([over.op ?? Op.CreateCurve, 254])),
        }],
      },
    },
  };
}

const expect3 = { mint, curve: curveKp.publicKey.toBase58(), creator: creatorKp.publicKey.toBase58() };

describe("verifyCreateTx", () => {
  it("accepts a successful CreateCurve with matching accounts", () => {
    const r = verifyCreateTx(createTx(), expect3);
    expect(r).toEqual({ ok: true, slot: 123, blockTime: 1_700_000_000 });
  });

  it("rejects a missing or failed transaction", () => {
    expect(verifyCreateTx(null, expect3).ok).toBe(false);
    const failed = verifyCreateTx(createTx({ err: { InstructionError: [0, "Custom"] } }), expect3);
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.reason).toMatch(/failed on-chain/);
  });

  it("rejects a transaction with no CreateCurve to our program", () => {
    expect(verifyCreateTx(createTx({ op: Op.Buy }), expect3).ok).toBe(false);
    expect(verifyCreateTx(createTx({ programId: TOKEN }), expect3).ok).toBe(false);
  });

  it("rejects mismatched curve, creator or mint", () => {
    const other = Keypair.generate().publicKey.toBase58();
    for (const over of [{ curve: other }, { creator: other }, { mint: other }]) {
      const r = verifyCreateTx(createTx(over), expect3);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toMatch(/does not match/);
    }
  });
});

function fakeCurve(over: Partial<CurveState> = {}): CurveState {
  return {
    address: curveKp.publicKey, legacy: false,
    mint: new PublicKey(mint), creator: creatorKp.publicKey,
    vt: 1_073_000_000_000_000n, vs: 30_000_000_000n, rt: 1_000_000_000_000_000n, rs: 0n,
    total: 1_000_000_000_000_000n, complete: false, settled: false, status: "active",
    venue: 0, pool: null, custody: new PublicKey(custody), custodyAuthority: new PublicKey(custodyAuthority),
    bump: 254, fee: 6_000_000_000n, minLiq: 100_000_000n, grad: 85_000_000_000n, floor: 0n,
    topup: 250_000_000n, feeRecipient: Keypair.generate().publicKey,
    solPool: 0n, tokPool: 0n, leftover: 0n, sold: 0n,
    global: GLOBAL_ADDRESS, cpmm: null, cpmmAuthority: null, cpmmConfig: null,
    ...over,
  };
}

function deps(over: Partial<RegisterDeps> = {}): { deps: RegisterDeps; saved: CoinRecord[] } {
  const saved: CoinRecord[] = [];
  return {
    saved,
    deps: {
      getTx: async () => createTx(),
      getCurveState: async () => fakeCurve(),
      save: async (c) => { saved.push(c); },
      now: () => 1_700_000_500,
      ...over,
    },
  };
}

const input = {
  signature: "sig", mint, curve: curveKp.publicKey.toBase58(), creator: creatorKp.publicKey.toBase58(),
  name: "Lean Cat", ticker: "LCAT",
};

describe("registerConfirmedLaunch (register-on-confirm)", () => {
  it("lists a verified launch with a seeded snapshot", async () => {
    const { deps: d, saved } = deps();
    const r = await registerConfirmedLaunch(input, d);
    expect(r).toEqual({ ok: true, mint, verified: true });
    expect(saved).toHaveLength(1);
    expect(saved[0].verified).toBe(true);
    expect(saved[0].launchSignature).toBe("sig");
    expect(saved[0].createdAt).toBe(1_700_000_000); // blockTime of the create tx
    expect(saved[0].snapshot?.rs).toBe("0");
    expect(saved[0].snapshot?.complete).toBe(false);
  });

  it("requires the confirmed signature", async () => {
    const { deps: d } = deps();
    const r = await registerConfirmedLaunch({ ...input, signature: "" }, d);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it("refuses a non-suffixed mint before touching the chain", async () => {
    const { deps: d, saved } = deps();
    const bad = Keypair.generate().publicKey.toBase58();
    const r = await registerConfirmedLaunch({ ...input, mint: bad }, d);
    expect(r.ok).toBe(false);
    expect(saved).toHaveLength(0);
  });

  it("refuses when the transaction cannot be verified", async () => {
    const { deps: d, saved } = deps({ getTx: async () => null });
    const r = await registerConfirmedLaunch(input, d);
    expect(r).toMatchObject({ ok: false, status: 422 });
    expect(saved).toHaveLength(0);
  });

  it("answers 409 while the curve account is not yet visible (client retries)", async () => {
    const { deps: d } = deps({ getCurveState: async () => null });
    const r = await registerConfirmedLaunch(input, d);
    expect(r).toMatchObject({ ok: false, status: 409 });
  });

  it("refuses when the on-chain curve disagrees with the create tx", async () => {
    const { deps: d, saved } = deps({
      getCurveState: async () => fakeCurve({ mint: Keypair.generate().publicKey }),
    });
    const r = await registerConfirmedLaunch(input, d);
    expect(r).toMatchObject({ ok: false, status: 422 });
    expect(saved).toHaveLength(0);
  });
});
