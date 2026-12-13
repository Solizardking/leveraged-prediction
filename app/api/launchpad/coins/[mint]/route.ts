import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { getCoin } from "@/app/lib/launchpad/server/store";
import { getCurve, getCurveByMint, getMetadata } from "@/app/lib/launchpad/program/rpc";
import { graduationProgress, marketCapLamports, spotPriceSol } from "@/app/lib/launchpad/program/quote";
import { geckoTerminal } from "@/app/lib/launchpad/server/geckoterminal";

export const dynamic = "force-dynamic";

const big = (v: bigint) => v.toString();

/** Live coin state: chain first (source of truth), store record for socials. */
export async function GET(_req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  let mintKey: PublicKey;
  try { mintKey = new PublicKey(mint); } catch {
    return NextResponse.json({ error: "invalid mint" }, { status: 400 });
  }
  const record = await getCoin(mint);
  const curve = record?.curve
    ? await getCurve(new PublicKey(record.curve)).catch(() => null)
    : await getCurveByMint(mintKey).catch(() => null);
  if (!curve) {
    return NextResponse.json({ error: "not a lean curve token", record }, { status: 404 });
  }
  const metadata = await getMetadata(mintKey).catch(() => null);
  // Market context (complement only): once a curve graduates, the token
  // trades on a DEX pool that GeckoTerminal tracks. Pre-graduation tokens
  // have no pool and this stays null; upstream errors degrade to null too —
  // the on-chain curve data above is the source of truth either way.
  const market = await geckoTerminal
    .tokenPools("solana", mint)
    .then((pools) => (pools.length ? pools[0] : null))
    .catch(() => null);
  return NextResponse.json({
    record,
    metadata,
    market,
    curve: {
      legacy: curve.legacy,
      address: curve.address.toBase58(),
      mint: curve.mint.toBase58(),
      creator: curve.creator.toBase58(),
      vt: big(curve.vt), vs: big(curve.vs), rt: big(curve.rt), rs: big(curve.rs),
      total: big(curve.total),
      complete: curve.complete, settled: curve.settled, status: curve.status,
      pool: curve.pool?.toBase58() ?? null,
      grad: big(curve.grad), fee: big(curve.fee), minLiq: big(curve.minLiq), topup: big(curve.topup),
      sold: big(curve.sold),
      priceSol: spotPriceSol(curve.vs, curve.vt),
      marketCapLamports: marketCapLamports(curve.vs, curve.vt, curve.total).toString(),
      graduationProgress: graduationProgress(curve.rs, curve.grad),
    },
  });
}
