import { describe, expect, it, vi } from "vitest";
import {
  GeckoTerminalClient,
  GtError,
  GT_API_VERSION,
} from "@/app/lib/launchpad/server/geckoterminal";

const poolPayload = {
  data: [
    {
      id: "solana_POOLADDR",
      type: "pool",
      attributes: {
        address: "POOLADDR",
        name: "TEST / SOL",
        base_token_price_usd: "0.25",
        base_token_price_native_currency: "0.004",
        fdv_usd: "250000",
        market_cap_usd: "240000",
        reserve_in_usd: "12000.5",
        volume_usd: { h24: "3000" },
        price_change_percentage: { h24: "1.5" },
        transactions: { h24: { buys: 10, sells: 4, buyers: 8, sellers: 3 } },
        pool_created_at: "2026-12-10T00:00:00Z",
      },
      relationships: {
        base_token: { data: { id: "solana_MINTADDR", type: "token" } },
        quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112", type: "token" } },
        dex: { data: { id: "solana_raydium", type: "dex" } },
      },
    },
  ],
  included: [
    { id: "solana_MINTADDR", type: "token", attributes: { name: "Test", symbol: "TEST" } },
    { id: "solana_So11111111111111111111111111111111111111112", type: "token", attributes: { name: "Wrapped SOL", symbol: "SOL" } },
    { id: "solana_raydium", type: "dex", attributes: { name: "Raydium" } },
  ],
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function client(fetchFn: ReturnType<typeof vi.fn>, extra: object = {}) {
  return new GeckoTerminalClient({
    fetchFn: fetchFn as never,
    apiKey: null,
    maxCallsPerMinute: 100_000, // throttle effectively off unless a test opts in
    ...extra,
  });
}

describe("geckoterminal client", () => {
  it("sends the pinned version Accept header and no key header when keyless", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(poolPayload));
    const gt = client(fetchFn);
    expect(gt.keyed).toBe(false);
    await gt.trendingPools();
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(
      `https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?include=base_token,quote_token,dex`,
    );
    expect(init.headers.Accept).toBe(`application/json;version=${GT_API_VERSION}`);
    expect(init.headers["x-cg-pro-api-key"]).toBeUndefined();
  });

  it("sends x-cg-pro-api-key only when a key is configured", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(poolPayload));
    const gt = client(fetchFn, { apiKey: "test-key-not-real" });
    expect(gt.keyed).toBe(true);
    await gt.newPools();
    const [, init] = fetchFn.mock.calls[0];
    expect(init.headers["x-cg-pro-api-key"]).toBe("test-key-not-real");
  });

  it("honors a base URL override", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(poolPayload));
    const gt = client(fetchFn, { baseUrl: "https://example.test/gt/" });
    await gt.trendingPools("solana");
    expect(fetchFn.mock.calls[0][0]).toContain("https://example.test/gt/networks/solana/trending_pools");
  });

  it("normalizes pool payloads", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(poolPayload));
    const pools = await client(fetchFn).trendingPools();
    expect(pools).toHaveLength(1);
    expect(pools[0]).toMatchObject({
      address: "POOLADDR",
      dex: "raydium",
      network: "solana",
      priceUsd: 0.25,
      reserveUsd: 12000.5,
      volume24hUsd: 3000,
      txns24h: { buys: 10, sells: 4, buyers: 8, sellers: 3 },
    });
    expect(pools[0].baseToken).toMatchObject({ address: "MINTADDR", symbol: "TEST" });
    expect(pools[0].quoteToken?.symbol).toBe("SOL");
  });

  it("serves repeat calls from the 60 s cache without a second fetch", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(poolPayload));
    const gt = client(fetchFn);
    await gt.trendingPools();
    await gt.trendingPools();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("throttles upstream calls to the configured per-minute spacing", async () => {
    const fetchFn = vi.fn().mockImplementation(() => Promise.resolve(jsonResponse(poolPayload)));
    // 600/min => 100 ms minimum spacing between upstream calls.
    const gt = client(fetchFn, { maxCallsPerMinute: 600 });
    const t0 = Date.now();
    await Promise.all([gt.trendingPools(), gt.newPools()]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(90);
  });

  it("surfaces upstream HTTP errors as GtError with the status", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ errors: [] }, 429));
    await expect(client(fetchFn).trendingPools()).rejects.toMatchObject({
      name: "GtError",
      status: 429,
    });
  });

  it("surfaces network failures as GtError status 0", async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError("offline"));
    await expect(client(fetchFn).trendingPools()).rejects.toBeInstanceOf(GtError);
  });

  it("normalizes OHLCV newest-first into ascending bars", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        data: {
          attributes: {
            ohlcv_list: [
              [1700003600, 2, 3, 1.5, 2.5, 100],
              [1700000000, 1, 2, 0.5, 1.8, 50],
            ],
          },
        },
      }),
    );
    const bars = await client(fetchFn).poolOhlcv("solana", "POOLADDR", "hour");
    expect(bars.map((b) => b.time)).toEqual([1700000000, 1700003600]);
    expect(bars[0]).toEqual({ time: 1700000000, open: 1, high: 2, low: 0.5, close: 1.8, volume: 50 });
    expect(fetchFn.mock.calls[0][0]).toContain("/networks/solana/pools/POOLADDR/ohlcv/hour");
  });

  it("maps simple token prices and reports missing addresses as null", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({ data: { attributes: { token_prices: { AAA: "1.25" } } } }),
    );
    const prices = await client(fetchFn).tokenPrice("solana", ["AAA", "BBB"]);
    expect(prices).toEqual({ AAA: 1.25, BBB: null });
    expect(fetchFn.mock.calls[0][0]).toContain("/simple/networks/solana/token_price/AAA,BBB");
  });

  it("builds the token pools path for a mint", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(poolPayload));
    await client(fetchFn).tokenPools("solana", "MINTADDR");
    expect(fetchFn.mock.calls[0][0]).toContain("/networks/solana/tokens/MINTADDR/pools");
  });
});
