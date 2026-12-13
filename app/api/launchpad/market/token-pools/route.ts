import { geckoTerminal } from "@/app/lib/launchpad/server/geckoterminal";
import { badRequest, respond } from "../_respond";

export const dynamic = "force-dynamic";

/** Top pools for a token — e.g. a graduated curve token's Raydium pool. */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const token = sp.get("token");
  if (!token) return badRequest("token query param required");
  const network = sp.get("network") ?? "solana";
  return respond(() => geckoTerminal.tokenPools(network, token));
}
