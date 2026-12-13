"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { PublicKey } from "@solana/web3.js";
import { decodeCurve, type CurveState } from "@/app/lib/launchpad/program/curve-layout";
import { getAccountBytes } from "@/app/lib/launchpad/program/rpc";
import { GENESIS_PRICE, type Candle, type Timeframe } from "@/app/lib/launchpad/program/history";
import { PythPriceChart } from "@/app/components/pyth-price-chart";
import type { PythHistoryBar } from "@/app/lib/pyth/server";
import { CurveTradePanel } from "@/app/components/launchpad/curve-trade-panel";
import { BondingProgress } from "@/app/components/launchpad/bonding-progress";
import { Replay } from "@/app/components/launchpad/replay";
import { fmtPriceSol, fmtSol, fmtTime, fmtTokens, shortKey } from "@/app/lib/launchpad/format";

interface CoinData {
  record: {
    name: string;
    ticker: string;
    description: string;
    image: string;
    curve: string;
    creator: string;
    verified?: boolean;
    website?: string;
    twitter?: string;
    telegram?: string;
    discord?: string;
  } | null;
  metadata: { name: string; symbol: string; uri: string } | null;
  curve: {
    legacy?: boolean;
    address: string;
    creator: string;
    rs: string;
    grad: string;
    complete: boolean;
    status: string;
    priceSol: number;
    sold: string;
    pool: string | null;
    vt: string;
    vs: string;
    rt: string;
    total: string;
    settled: boolean;
    fee: string;
    minLiq: string;
    topup: string;
  };
}

/**
 * Tradeable from first load: the API response already carries the full
 * curve state, so the trade panel renders from it immediately. The
 * browser's own direct chain read then replaces it with fresher state
 * when it lands — trading never waits on that second fetch.
 *
 * The price chart is Lever's own PythPriceChart component, fed with the
 * curve's candle series (reconstructed from chain trades by replaying
 * the program's quote math — see program/history).
 */
function curveStateFromApi(mint: string, c: CoinData["curve"]): CurveState {
  return {
    address: new PublicKey(c.address),
    legacy: c.legacy ?? false,
    mint: new PublicKey(mint),
    creator: new PublicKey(c.creator),
    vt: BigInt(c.vt),
    vs: BigInt(c.vs),
    rt: BigInt(c.rt),
    rs: BigInt(c.rs),
    total: BigInt(c.total),
    complete: c.complete,
    settled: c.settled,
    status: c.status as CurveState["status"],
    venue: 0,
    pool: c.pool ? new PublicKey(c.pool) : null,
    custody: PublicKey.default,
    custodyAuthority: PublicKey.default,
    bump: 0,
    fee: BigInt(c.fee),
    minLiq: BigInt(c.minLiq),
    grad: BigInt(c.grad),
    floor: 0n,
    topup: BigInt(c.topup),
    feeRecipient: PublicKey.default,
    solPool: 0n,
    tokPool: 0n,
    leftover: 0n,
    sold: BigInt(c.sold),
    global: null,
    cpmm: null,
    cpmmAuthority: null,
    cpmmConfig: null,
  };
}

interface TradeRow {
  signature: string;
  time: number;
  side: string;
  trader: string;
  solAmount: string;
  tokenAmount: string;
  execPrice: number;
}

const TIMEFRAMES: Timeframe[] = ["1m", "5m", "1h", "6h", "1d"];
type Tab = "chart" | "replay" | "trades";

export default function CoinPage() {
  const { mint } = useParams<{ mint: string }>();
  const [data, setData] = useState<CoinData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [liveCurve, setLiveCurve] = useState<CurveState | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [tf, setTf] = useState<Timeframe>("5m");
  const [tab, setTab] = useState<Tab>("chart");
  const [trades, setTrades] = useState<TradeRow[]>([]);

  const loadCoin = useCallback(async () => {
    const r = await fetch(`/api/launchpad/coins/${mint}`);
    if (!r.ok) {
      setError(
        r.status === 404
          ? "Not a Lean Curve token — this mint has no native curve."
          : "Failed to load coin",
      );
      return;
    }
    const j = (await r.json()) as CoinData;
    setData(j);
    const bytes = await getAccountBytes(new PublicKey(j.curve.address)).catch(() => null);
    if (bytes) {
      try {
        setLiveCurve(decodeCurve(new PublicKey(j.curve.address), bytes));
      } catch {
        /* keep API state */
      }
    }
  }, [mint]);

  useEffect(() => {
    loadCoin();
    const iv = setInterval(loadCoin, 20_000);
    return () => clearInterval(iv);
  }, [loadCoin]);

  useEffect(() => {
    let live = true;
    fetch(`/api/launchpad/coins/${mint}/candles?timeframe=${tf}`)
      .then((r) => r.json())
      .then((j) => {
        if (live) setCandles(j.candles ?? []);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [mint, tf, tab]);

  useEffect(() => {
    if (tab !== "trades") return;
    let live = true;
    const load = () =>
      fetch(`/api/launchpad/coins/${mint}/trades`)
        .then((r) => r.json())
        .then((j) => {
          if (live) setTrades(j.trades ?? []);
        })
        .catch(() => undefined);
    load();
    const iv = setInterval(load, 20_000);
    return () => {
      live = false;
      clearInterval(iv);
    };
  }, [mint, tab]);

  if (error) {
    return (
      <div className="lp-card">
        <h1>Launch not found</h1>
        <p className="lp-muted">{error}</p>
        <p className="lp-muted lp-small">
          The page resolves only Lean Curve tokens. A mint with no curve account on our program
          has nothing to trade here.
        </p>
      </div>
    );
  }
  if (!data) return <p className="lp-muted">Loading coin…</p>;

  const name = data.record?.name || data.metadata?.name || "Unnamed";
  const ticker = data.record?.ticker || data.metadata?.symbol || "?";
  const image = data.record?.image || "";
  const curve = liveCurve ?? curveStateFromApi(mint, data.curve);
  const bars: PythHistoryBar[] = candles.map((c) => ({
    time: c.time,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  }));

  return (
    <div className="lp-coin">
      <header className="lp-coin-head">
        {image ? (
          <img src={image} alt="" className="lp-launch-img" />
        ) : (
          <div className="lp-launch-img lp-placeholder" />
        )}
        <div>
          <h1>
            {name} <span className="lp-muted">${ticker}</span>
          </h1>
          <p className="lp-muted lp-small">
            mint {shortKey(mint)} · curve {shortKey(data.curve.address)} · creator{" "}
            {shortKey(data.curve.creator)}
            {data.curve.legacy ? (
              <>
                {" "}
                · <span className="lp-warn">legacy pre-upgrade curve</span>
              </>
            ) : null}
            {data.record?.verified ? <> · launch verified on-chain</> : null}
          </p>
          <p className="lp-coin-price">
            {fmtPriceSol(data.curve.priceSol)} · {fmtSol(BigInt(data.curve.rs))} raised ·{" "}
            {fmtTokens(BigInt(data.curve.sold))} sold
          </p>
          {data.record?.description ? <p className="lp-muted">{data.record.description}</p> : null}
        </div>
      </header>

      <div className="lp-coin-layout">
        <div className="lp-coin-main">
          <BondingProgress
            rs={BigInt(data.curve.rs)}
            grad={BigInt(data.curve.grad)}
            complete={data.curve.complete}
          />
          <div className="lp-tabs" role="tablist" aria-label="Coin views">
            <button className={tab === "chart" ? "lp-on" : ""} onClick={() => setTab("chart")} type="button">
              Chart
            </button>
            <button className={tab === "replay" ? "lp-on" : ""} onClick={() => setTab("replay")} type="button">
              Replay
            </button>
            <button className={tab === "trades" ? "lp-on" : ""} onClick={() => setTab("trades")} type="button">
              Trades
            </button>
            {tab === "chart" ? (
              <span className="lp-tf-group">
                {TIMEFRAMES.map((t) => (
                  <button
                    key={t}
                    className={`lp-chip-btn ${tf === t ? "lp-on" : ""}`}
                    onClick={() => setTf(t)}
                    type="button"
                  >
                    {t}
                  </button>
                ))}
              </span>
            ) : null}
          </div>

          {tab === "chart" ? (
            <PythPriceChart bars={bars} lastPrice={data.curve.priceSol} label={`${ticker} / SOL`} />
          ) : null}
          {tab === "replay" ? <Replay mint={mint} genesisPrice={GENESIS_PRICE} /> : null}
          {tab === "trades" ? (
            <div className="lp-tape">
              {trades.length === 0 ? (
                <p className="lp-muted">No trades yet.</p>
              ) : (
                trades
                  .slice()
                  .reverse()
                  .map((t) => (
                    <div key={t.signature} className="lp-tape-row lp-lit">
                      <span className={t.side === "buy" ? "lp-buy" : "lp-sell"}>
                        {t.side.toUpperCase()}
                      </span>
                      <span>{fmtTokens(BigInt(t.tokenAmount))} tokens</span>
                      <span>{fmtSol(BigInt(t.solAmount))}</span>
                      <span className="lp-muted">
                        {shortKey(t.trader)} · {fmtTime(t.time)}
                      </span>
                    </div>
                  ))
              )}
            </div>
          ) : null}
        </div>

        <aside className="lp-coin-side">
          <CurveTradePanel curve={curve} onTraded={loadCoin} />
        </aside>
      </div>
    </div>
  );
}
