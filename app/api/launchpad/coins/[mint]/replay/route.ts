import { NextResponse } from "next/server";
import { getCoin } from "@/app/lib/launchpad/server/store";
import { fetchCurveTrades, GENESIS_PRICE } from "@/app/lib/launchpad/program/history";
import { PublicKey } from "@solana/web3.js";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Replay series: the full trade tape with the price after each step.
 * The replay UI steps through these events; price/candles derive from the
 * same replayed curve math as the history endpoint (see program/history).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const record = await getCoin(mint);
  if (!record?.curve) return NextResponse.json({ error: "unknown coin" }, { status: 404 });
  const { trades, reserves, complete } = await fetchCurveTrades(new PublicKey(record.curve), 1000);
  return NextResponse.json({
    genesisPrice: GENESIS_PRICE,
    complete,
    finalReserves: {
      vs: reserves.vs.toString(), vt: reserves.vt.toString(),
      rs: reserves.rs.toString(), rt: reserves.rt.toString(),
    },
    steps: trades.map((t) => ({ ...t, solAmount: t.solAmount.toString(), tokenAmount: t.tokenAmount.toString() })),
  });
}
