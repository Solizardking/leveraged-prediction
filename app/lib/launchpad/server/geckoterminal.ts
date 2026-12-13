/**
 * GeckoTerminal Public API v2 client (server-side only).
 *
 * Docs: https://api.geckoterminal.com/api/v2 — base URL overridable with
 * GT_BASE_URL. Every request carries the pinned API version header
 * `Accept: application/json;version=20230203`. When CG_API_KEY is set in the
 * environment it is sent as `x-cg-pro-api-key`; with no key the client runs
 * against the public (keyless) API. The key is never logged or returned.
 *
 * Rate discipline: the public API allows ~10 calls/min and caches responses
 * upstream for 1 minute, so this client keeps a 60 s in-memory cache and a
 * minimum-interval throttle (default 8 upstream calls/min keyless, 30/min
 * keyed) shared by all callers in the process. Cache hits never consume
 * throttle budget. Upstream failures surface as GtError — callers must not
 * substitute fabricated data.
 */

export const GT_API_VERSION = "20230203";
export const GT_DEFAULT_BASE_URL = "https://api.geckoterminal.com/api/v2";

export class GtError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "GtError";
    this.status = status;
  }
}

export interface GtPool {
  id: string;
  address: string;
  name: string;
  dex: string | null;
  network: string | null;
  baseToken: { id: string; address: string; name: string; symbol: string } | null;
  quoteToken: { id: string; address: string; name: string; symbol: string } | null;
  priceUsd: number | null;
  priceNative: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  txns24h: { buys: number; sells: number; buyers: number; sellers: number } | null;
  priceChange24hPct: number | null;
  createdAt: string | null;
}

export interface GtOhlcvBar {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export interface GtClientOptions {
  baseUrl?: string;
  apiKey?: string | null;
  fetchFn?: FetchFn;
  now?: () => number;
  cacheTtlMs?: number;
  /** Max upstream calls per minute; cache hits are free. */
  maxCallsPerMinute?: number;
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

interface GtResource {
  id: string;
  type: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<string, { data?: { id: string; type: string } | null }>;
}

function tokenRef(res: GtResource | undefined) {
  if (!res) return null;
  // GeckoTerminal token ids look like "solana_<address>".
  const address = res.id.includes("_") ? res.id.slice(res.id.indexOf("_") + 1) : res.id;
  const a = res.attributes ?? {};
  return {
    id: res.id,
    address,
    name: String(a.name ?? ""),
    symbol: String(a.symbol ?? ""),
  };
}

export function normalizePool(raw: GtResource, included: GtResource[]): GtPool {
  const a = raw.attributes ?? {};
  const byId = new Map(included.map((r) => [`${r.type}:${r.id}`, r]));
  const rel = (name: string) => {
    const d = raw.relationships?.[name]?.data;
    return d ? byId.get(`${d.type}:${d.id}`) : undefined;
  };
  const dexRes = rel("dex");
  const txns = (a.transactions as Record<string, Record<string, number>> | undefined)?.h24;
  return {
    id: raw.id,
    address: String(a.address ?? ""),
    name: String(a.name ?? ""),
    dex: dexRes ? dexRes.id.slice(dexRes.id.indexOf("_") + 1) : null,
    network: raw.id.includes("_") ? raw.id.slice(0, raw.id.indexOf("_")) : null,
    baseToken: tokenRef(rel("base_token")),
    quoteToken: tokenRef(rel("quote_token")),
    priceUsd: num(a.base_token_price_usd),
    priceNative: num(a.base_token_price_native_currency),
    fdvUsd: num(a.fdv_usd),
    marketCapUsd: num(a.market_cap_usd),
    reserveUsd: num(a.reserve_in_usd),
    volume24hUsd: num((a.volume_usd as Record<string, unknown> | undefined)?.h24),
    txns24h: txns
      ? { buys: txns.buys ?? 0, sells: txns.sells ?? 0, buyers: txns.buyers ?? 0, sellers: txns.sellers ?? 0 }
      : null,
    priceChange24hPct: num((a.price_change_percentage as Record<string, unknown> | undefined)?.h24),
    createdAt: (a.pool_created_at as string | null) ?? null,
  };
}

export class GeckoTerminalClient {
  private baseUrl: string;
  private apiKey: string | null;
  private fetchFn: FetchFn;
  private now: () => number;
  private cacheTtlMs: number;
  private minIntervalMs: number;
  private cache = new Map<string, { at: number; data: unknown }>();
  private lastCallAt = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(opts: GtClientOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? process.env.GT_BASE_URL ?? GT_DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.apiKey = opts.apiKey !== undefined ? opts.apiKey : process.env.CG_API_KEY || null;
    this.fetchFn = opts.fetchFn ?? ((url, init) => fetch(url, init));
    this.now = opts.now ?? (() => Date.now());
    this.cacheTtlMs = opts.cacheTtlMs ?? 60_000;
    const perMinute = opts.maxCallsPerMinute ?? (this.apiKey ? 30 : 8);
    this.minIntervalMs = perMinute > 0 ? Math.ceil(60_000 / perMinute) : 0;
  }

  get keyed(): boolean {
    return this.apiKey !== null;
  }

  /** Serialize upstream calls so consecutive fetches are >= minInterval apart. */
  private throttle<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const wait = this.lastCallAt + this.minIntervalMs - this.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.lastCallAt = this.now();
      return fn();
    });
    // Keep the chain alive even when a call fails.
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  private async get<T>(path: string): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const hit = this.cache.get(url);
    if (hit && this.now() - hit.at < this.cacheTtlMs) return hit.data as T;
    const data = await this.throttle(async () => {
      const headers: Record<string, string> = {
        Accept: `application/json;version=${GT_API_VERSION}`,
      };
      if (this.apiKey) headers["x-cg-pro-api-key"] = this.apiKey;
      let res: Response;
      try {
        res = await this.fetchFn(url, { headers, signal: AbortSignal.timeout(10_000) });
      } catch (e) {
        throw new GtError(0, `GeckoTerminal request failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (!res.ok) {
        throw new GtError(res.status, `GeckoTerminal upstream ${res.status} for ${path}`);
      }
      return (await res.json()) as T;
    });
    this.cache.set(url, { at: this.now(), data });
    return data as T;
  }

  private async pools(path: string): Promise<GtPool[]> {
    const body = await this.get<{ data?: GtResource[]; included?: GtResource[] }>(path);
    const included = body.included ?? [];
    return (body.data ?? []).map((p) => normalizePool(p, included));
  }

  trendingPools(network = "solana"): Promise<GtPool[]> {
    return this.pools(`/networks/${network}/trending_pools?include=base_token,quote_token,dex`);
  }

  newPools(network = "solana"): Promise<GtPool[]> {
    return this.pools(`/networks/${network}/new_pools?include=base_token,quote_token,dex`);
  }

  tokenPools(network: string, tokenAddress: string): Promise<GtPool[]> {
    return this.pools(
      `/networks/${network}/tokens/${tokenAddress}/pools?include=base_token,quote_token,dex`,
    );
  }

  async poolOhlcv(
    network: string,
    poolAddress: string,
    timeframe: string,
    opts: { aggregate?: number; limit?: number } = {},
  ): Promise<GtOhlcvBar[]> {
    const qs = new URLSearchParams();
    if (opts.aggregate) qs.set("aggregate", String(opts.aggregate));
    if (opts.limit) qs.set("limit", String(opts.limit));
    const suffix = qs.toString() ? `?${qs}` : "";
    const body = await this.get<{ data?: { attributes?: { ohlcv_list?: number[][] } } }>(
      `/networks/${network}/pools/${poolAddress}/ohlcv/${timeframe}${suffix}`,
    );
    const list = body.data?.attributes?.ohlcv_list ?? [];
    // Upstream returns newest first; normalize to ascending time.
    return list
      .map((r) => ({ time: r[0], open: r[1], high: r[2], low: r[3], close: r[4], volume: r[5] }))
      .sort((x, y) => x.time - y.time);
  }

  async tokenPrice(network: string, addresses: string[]): Promise<Record<string, number | null>> {
    const body = await this.get<{ data?: { attributes?: { token_prices?: Record<string, string> } } }>(
      `/simple/networks/${network}/token_price/${addresses.join(",")}`,
    );
    const prices = body.data?.attributes?.token_prices ?? {};
    const out: Record<string, number | null> = {};
    for (const a of addresses) out[a] = num(prices[a]);
    return out;
  }
}

/** Shared process-wide client (cache + throttle are per-process by design). */
export const geckoTerminal = new GeckoTerminalClient();
