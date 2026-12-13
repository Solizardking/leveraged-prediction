import { NextResponse } from "next/server";
import { getCoin } from "@/app/lib/launchpad/server/store";
import { buildCandles, fetchCurveTrades, GENESIS_PRICE, TIMEFRAMES, type Timeframe } from "@/app/lib/launchpad/program/history";
import { PublicKey } from "@solana/web3.js";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const record = await getCoin(mint);
  if (!record?.curve) return NextResponse.json({ error: "unknown coin" }, { status: 404 });
  const tfParam = new URL(req.url).searchParams.get("timeframe") ?? "5m";
  const tf: Timeframe = tfParam in TIMEFRAMES ? (tfParam as Timeframe) : "5m";
  const { trades, complete } = await fetchCurveTrades(new PublicKey(record.curve), 500);
  return NextResponse.json({ timeframe: tf, candles: buildCandles(trades, tf, GENESIS_PRICE), complete });
}
