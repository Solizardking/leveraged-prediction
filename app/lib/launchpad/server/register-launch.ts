import { PublicKey } from "@solana/web3.js";
import { assertMintSuffix } from "@/app/lib/launchpad/grind";
import { spotPriceSol } from "@/app/lib/launchpad/program/quote";
import type { CurveState } from "@/app/lib/launchpad/program/curve-layout";
import { verifyCreateTx, type TransactionJson } from "./verify-create";
import { upsertCoin, type CoinRecord } from "./store";

/**
 * Register-on-confirm (pass 2): the moment a create transaction confirms,
 * the client submits its signature here; the server verifies the launch
 * against the chain BEFORE the token is listed, so the home page and the
 * feed show it immediately — no waiting for the listener's next scan. The
 * listener remains the backstop and reconciles/refreshes the record on
 * every scan (it upserts the same shape).
 *
 * Verification chain (all must pass):
 *  1. mint ends in LEAN or PQ (the suffix rule, re-checked server-side);
 *  2. the submitted transaction exists, succeeded, and contains a
 *     CreateCurve instruction to our program whose curve / creator /
 *     mint accounts are exactly the ones claimed (verifyCreateTx);
 *  3. the curve account decodes on-chain with the same mint + creator,
 *     and its snapshot seeds the listing so the card is live at once.
 *
 * Dependencies are injectable so the whole chain is unit-testable.
 */

export interface RegisterDeps {
  getTx: (signature: string) => Promise<TransactionJson | null>;
  getCurveState: (curve: PublicKey) => Promise<CurveState | null>;
  save: (coin: CoinRecord) => Promise<void>;
  now?: () => number;
}

export interface RegisterInput {
  signature: string;
  mint: string;
  curve: string;
  creator: string;
  name?: string;
  ticker?: string;
  description?: string;
  image?: string;
  metadataUri?: string;
  website?: string;
  twitter?: string;
  telegram?: string;
  discord?: string;
  venue?: string;
}

export type RegisterResult =
  | { ok: true; mint: string; verified: true }
  | { ok: false; status: number; error: string };

const clip = (s: string | undefined, max: number) => (s ?? "").slice(0, max);

export async function registerConfirmedLaunch(input: RegisterInput, deps: RegisterDeps): Promise<RegisterResult> {
  if (!input.signature) return { ok: false, status: 400, error: "signature required" };
  if (!input.mint || !input.curve || !input.creator) {
    return { ok: false, status: 400, error: "mint, curve and creator required" };
  }
  let mintKey: PublicKey, curveKey: PublicKey;
  try {
    mintKey = new PublicKey(input.mint);
    curveKey = new PublicKey(input.curve);
    new PublicKey(input.creator);
  } catch {
    return { ok: false, status: 400, error: "invalid public key" };
  }
  try {
    assertMintSuffix(mintKey);
  } catch (e) {
    return { ok: false, status: 400, error: e instanceof Error ? e.message : "bad mint" };
  }

  const tx = await deps.getTx(input.signature).catch(() => null);
  const verdict = verifyCreateTx(tx, { mint: input.mint, curve: input.curve, creator: input.creator });
  if (!verdict.ok) return { ok: false, status: 422, error: `create not verified: ${verdict.reason}` };

  const curve = await deps.getCurveState(curveKey).catch(() => null);
  if (!curve) {
    // Tx is confirmed, so the account exists; this is RPC lag. Ask the
    // client to retry rather than listing an unverified record.
    return { ok: false, status: 409, error: "curve account not visible yet — retry register" };
  }
  if (!curve.mint.equals(mintKey) || curve.creator.toBase58() !== input.creator) {
    return { ok: false, status: 422, error: "curve account mint/creator does not match the create transaction" };
  }

  const now = deps.now?.() ?? Math.floor(Date.now() / 1000);
  const coin: CoinRecord = {
    mint: input.mint,
    curve: input.curve,
    creator: input.creator,
    name: clip(input.name, 64),
    ticker: clip(input.ticker, 16),
    description: clip(input.description, 1000),
    image: clip(input.image, 512),
    metadataUri: clip(input.metadataUri, 512),
    website: clip(input.website, 256) || undefined,
    twitter: clip(input.twitter, 256) || undefined,
    telegram: clip(input.telegram, 256) || undefined,
    discord: clip(input.discord, 256) || undefined,
    venue: input.venue === "tape" ? "tape" : "native",
    createdAt: verdict.blockTime ?? now,
    verified: true,
    launchSignature: input.signature,
    snapshot: {
      rs: curve.rs.toString(), rt: curve.rt.toString(),
      vs: curve.vs.toString(), vt: curve.vt.toString(),
      complete: curve.complete, status: curve.status,
      priceSol: spotPriceSol(curve.vs, curve.vt),
      updatedAt: now,
    },
  };
  await deps.save(coin);
  return { ok: true, mint: input.mint, verified: true };
}
