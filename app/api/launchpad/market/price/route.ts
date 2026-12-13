import { geckoTerminal } from "@/app/lib/launchpad/server/geckoterminal";
import { badRequest, respond } from "../_respond";

export const dynamic = "force-dynamic";

/** Simple USD token prices by address (comma-separated, max 30). */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const raw = sp.get("addresses");
  if (!raw) return badRequest("addresses query param required");
  const addresses = raw.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 30);
  if (!addresses.length) return badRequest("no addresses given");
  const network = sp.get("network") ?? "solana";
  return respond(() => geckoTerminal.tokenPrice(network, addresses));
}
