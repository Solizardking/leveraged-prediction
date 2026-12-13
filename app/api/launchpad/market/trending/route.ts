import { geckoTerminal } from "@/app/lib/launchpad/server/geckoterminal";
import { respond } from "../_respond";

export const dynamic = "force-dynamic";

/** Trending Solana pools (GeckoTerminal, 60 s server cache). */
export async function GET(req: Request) {
  const network = new URL(req.url).searchParams.get("network") ?? "solana";
  return respond(() => geckoTerminal.trendingPools(network));
}
