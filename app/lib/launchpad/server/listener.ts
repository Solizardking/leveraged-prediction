import { PublicKey } from "@solana/web3.js";
import { PROGRAM_DEPLOY_SLOT } from "@/app/lib/launchpad/program/constants";
import { listCurves, getMetadata } from "@/app/lib/launchpad/program/rpc";
import { spotPriceSol } from "@/app/lib/launchpad/program/quote";
import { loadDb, saveDb, upsertCoin, type CoinRecord } from "./store";

/**
 * Launch listener / indexer — our adaptation of the reference backend's
 * chain-listener pattern, pointed at OUR curve program.
 *
 * Polls the program's accounts, decodes every curve, and upserts a coin
 * record (merging on-chain metadata) so the home feed shows every new
 * launch. Runs in-process on a lazy interval guard for the Next.js server,
 * and standalone via `npm run listen` for a real deployment.
 */

let lastRun = 0;
let running: Promise<number> | null = null;
const MIN_INTERVAL_MS = 15_000;

/** Indexer health, surfaced on the home feed as a small status line. */
export interface ListenerStatus {
  lastRunAt: number | null; // unix seconds
  lastCount: number;
  lastError: string | null;
  intervalMs: number;
  /** Coverage floor: the program's deploy slot. GPA scans return every
   *  live account the program owns, so pre-upgrade (legacy 408 B) curves
   *  are covered by construction — no slot filter exists in the scan. */
  fromSlot: number;
}
const status: ListenerStatus = {
  lastRunAt: null, lastCount: 0, lastError: null,
  intervalMs: MIN_INTERVAL_MS, fromSlot: PROGRAM_DEPLOY_SLOT,
};
export function listenerStatus(): ListenerStatus {
  return { ...status };
}

export async function runListenerOnce(): Promise<number> {
  const curves = await listCurves();
  const db = await loadDb();
  let changed = 0;
  for (const c of curves) {
    const mint = c.mint.toBase58();
    const existing = db.coins[mint];
    let meta = existing;
    if (!existing?.name) {
      const md = await getMetadata(c.mint).catch(() => null);
      let image = "";
      let description = "";
      if (md?.uri) {
        try {
          const res = await fetch(md.uri, { signal: AbortSignal.timeout(8000) });
          if (res.ok) {
            const j = (await res.json()) as { image?: string; description?: string };
            image = j.image ?? "";
            description = j.description ?? "";
          }
        } catch { /* metadata host unreachable — keep chain data only */ }
      }
      meta = {
        mint,
        curve: c.address.toBase58(),
        creator: c.creator.toBase58(),
        name: md?.name ?? "",
        ticker: md?.symbol ?? "",
        description,
        image,
        metadataUri: md?.uri ?? "",
        venue: "native",
        createdAt: existing?.createdAt ?? Math.floor(Date.now() / 1000),
      } satisfies CoinRecord;
    }
    await upsertCoin({
      ...meta!,
      legacy: c.legacy,
      snapshot: {
        rs: c.rs.toString(), rt: c.rt.toString(), vs: c.vs.toString(), vt: c.vt.toString(),
        complete: c.complete, status: c.status,
        priceSol: spotPriceSol(c.vs, c.vt),
        updatedAt: Math.floor(Date.now() / 1000),
      },
    });
    changed++;
  }
  await saveDb();
  return changed;
}

/** Lazy trigger used by API routes: at most one scan per interval. */
export function kickListener(): Promise<number> {
  const now = Date.now();
  if (running) return running;
  if (now - lastRun < MIN_INTERVAL_MS) return Promise.resolve(0);
  lastRun = now;
  running = runListenerOnce()
    .then((n) => {
      status.lastRunAt = Math.floor(Date.now() / 1000);
      status.lastCount = n;
      status.lastError = null;
      return n;
    })
    .catch((e) => {
      status.lastRunAt = Math.floor(Date.now() / 1000);
      status.lastError = e instanceof Error ? e.message : String(e);
      return 0;
    })
    .finally(() => { running = null; });
  return running;
}

export const listenerProgram = new PublicKey("Ce7VhHqg6URfPTLqQHafQuZ2GVjE7mbys2Tq2H8kHvxn");
