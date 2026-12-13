import { geckoTerminal } from "@/app/lib/launchpad/server/geckoterminal";
import { badRequest, respond } from "../_respond";

export const dynamic = "force-dynamic";

/** Pool OHLCV (timeframe: minute|hour|day; aggregate + limit optional). */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const pool = sp.get("pool");
  if (!pool) return badRequest("pool query param required");
  const network = sp.get("network") ?? "solana";
  const timeframe = sp.get("timeframe") ?? "hour";
  if (!["minute", "hour", "day"].includes(timeframe)) return badRequest("timeframe must be minute|hour|day");
  const aggregate = Number(sp.get("aggregate") ?? "") || undefined;
  const limit = Number(sp.get("limit") ?? "") || undefined;
  return respond(() => geckoTerminal.poolOhlcv(network, pool, timeframe, { aggregate, limit }));
}
