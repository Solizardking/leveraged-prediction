import { NextResponse } from "next/server";
import { getCoin } from "@/app/lib/launchpad/server/store";
import { fetchCurveTrades } from "@/app/lib/launchpad/program/history";
import { PublicKey } from "@solana/web3.js";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const ser = (t: Awaited<ReturnType<typeof fetchCurveTrades>>["trades"][number]) => ({
  ...t, solAmount: t.solAmount.toString(), tokenAmount: t.tokenAmount.toString(),
});

export async function GET(req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const record = await getCoin(mint);
  if (!record?.curve) return NextResponse.json({ error: "unknown coin" }, { status: 404 });
  const limit = Math.min(1000, Number(new URL(req.url).searchParams.get("limit") ?? 300));
  const { trades, complete } = await fetchCurveTrades(new PublicKey(record.curve), limit);
  return NextResponse.json({ trades: trades.map(ser), complete });
}
