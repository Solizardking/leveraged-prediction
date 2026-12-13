import { NextResponse } from "next/server";
import { allCoins } from "@/app/lib/launchpad/server/store";
import { kickListener, listenerStatus } from "@/app/lib/launchpad/server/listener";
import { getGlobal } from "@/app/lib/launchpad/program/rpc";

export const dynamic = "force-dynamic";

/**
 * Home feed: every launch in the index. New launches land here two ways —
 * register-on-confirm the moment a create confirms (verified server-side
 * against the chain), and the listener/indexer as backstop. `indexer`
 * reports the listener's own health so the UI can show a small honest
 * status line instead of a dead "stalled" panel.
 */
export async function GET() {
  await kickListener();
  const coins = await allCoins();
  const indexer = listenerStatus();
  let global: Record<string, string> | null = null;
  try {
    const g = await getGlobal();
    global = {
      migrationFee: g.migrationFee.toString(),
      minLiquidity: g.minLiquidity.toString(),
      graduationThreshold: g.graduationThreshold.toString(),
      crankTopup: g.crankTopup.toString(),
      feeRecipient: g.feeRecipient.toBase58(),
    };
  } catch { /* RPC hiccup — feed still renders from the index */ }
  return NextResponse.json({ source: "lean-curve", checkedAt: new Date().toISOString(), global, indexer, items: coins });
}
