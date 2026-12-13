import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { getCurve, getTransactionJson } from "@/app/lib/launchpad/program/rpc";
import { registerConfirmedLaunch, type RegisterInput } from "@/app/lib/launchpad/server/register-launch";
import { upsertCoin } from "@/app/lib/launchpad/server/store";

export const dynamic = "force-dynamic";

/**
 * Register-on-confirm: the client submits the CONFIRMED create signature;
 * the server verifies it against the chain (transaction contents + the
 * curve account itself) before the token is listed. See
 * src/server/registerLaunch.ts for the verification chain. Nothing is
 * listed on the client's word alone, and a non-LEAN/PQ mint is refused.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as RegisterInput | null;
  if (!body) return NextResponse.json({ error: "json body required" }, { status: 400 });
  const result = await registerConfirmedLaunch(body, {
    getTx: (sig) => getTransactionJson(sig),
    getCurveState: (curve: PublicKey) => getCurve(curve),
    save: (coin) => upsertCoin(coin),
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, mint: result.mint, verified: result.verified });
}
