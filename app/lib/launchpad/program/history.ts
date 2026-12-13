import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { CURVE_PROGRAM_ID, Op, TOTAL_SUPPLY, VIRTUAL_SOL, VIRTUAL_TOKEN } from "./constants";
import { rpcCall } from "./rpc";
import { applyBuy, applySell, spotPriceSol, type CurveReserves } from "./quote";

/**
 * Trade history reconstructed from chain — adapted from the reference
 * app's history/candles approach, rewritten for OUR curve program.
 *
 * Method: pull the curve account's signatures, fetch each transaction
 * (always with maxSupportedTransactionVersion: 1), pick out our program's
 * Buy/Sell instructions, and REPLAY the program's own quote math from the
 * genesis reserves. Replay is deterministic — the program's state after
 * each trade is a pure function of the trade sequence — so the price
 * series, candles and the replay tape all come from the same pass.
 *
 * Data-source limit (stated plainly): history is bounded by what public
 * RPC returns for getSignaturesForAddress (newest ~1,000 per page) and by
 * per-transaction fetches; there is no separate indexer in v1. Very old
 * or extremely active coins may need paging beyond what one request does.
 */

export interface Trade {
  signature: string;
  slot: number;
  time: number; // unix seconds
  side: "buy" | "sell";
  trader: string;
  /** Lamports in (buy) or out (sell). */
  solAmount: bigint;
  /** Token base units out (buy) or in (sell). */
  tokenAmount: bigint;
  /** Spot price (SOL per whole token) AFTER this trade. */
  priceAfter: number;
  /** Execution price (SOL per whole token) of this trade. */
  execPrice: number;
}

export interface HistoryResult {
  trades: Trade[];
  /** Final replayed reserves; compare against the live curve account. */
  reserves: CurveReserves;
  complete: boolean; // true when every signature was fetched + parsed
}

interface TxInstructionJson {
  programId: string;
  accounts: number[]; // indices into static keys ++ loaded addresses
  data: string; // base58
}
interface TxJson {
  slot: number;
  blockTime?: number | null;
  transaction: { message: { accountKeys: string[]; instructions: TxInstructionJson[] }; signatures: string[] };
  meta: { err: unknown; loadedAddresses?: { writable: string[]; readonly: string[] } } | null;
}

const GENESIS: CurveReserves = { vs: VIRTUAL_SOL, vt: VIRTUAL_TOKEN, rs: 0n, rt: TOTAL_SUPPLY };

const readU64 = (d: Uint8Array, off: number): bigint =>
  new DataView(d.buffer, d.byteOffset, d.byteLength).getBigUint64(off, true);

export async function fetchCurveTrades(curve: PublicKey, limit = 300): Promise<HistoryResult> {
  const sigs = await rpcCall<Array<{ signature: string; slot: number; err: unknown; blockTime?: number | null }>>(
    "getSignaturesForAddress",
    [curve.toBase58(), { limit, commitment: "confirmed" }],
  );
  const ok = sigs.filter((s) => !s.err).reverse(); // chronological
  const trades: Trade[] = [];
  let reserves: CurveReserves = { ...GENESIS };
  let complete = true;
  for (const s of ok) {
    let tx: TxJson | null = null;
    try {
      tx = await rpcCall<TxJson | null>("getTransaction", [
        s.signature,
        { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 },
      ]);
    } catch { complete = false; continue; }
    if (!tx || tx.meta?.err) { continue; }
    const allKeys = [
      ...tx.transaction.message.accountKeys,
      ...(tx.meta?.loadedAddresses?.writable ?? []),
      ...(tx.meta?.loadedAddresses?.readonly ?? []),
    ];
    for (const ix of tx.transaction.message.instructions) {
      if (ix.programId !== CURVE_PROGRAM_ID.toBase58()) continue;
      if (!ix.accounts.length || allKeys[ix.accounts[0]] !== curve.toBase58()) continue;
      const data = bs58.decode(ix.data);
      if (data.length < 17) continue;
      const op = data[0];
      const trader = (ix.accounts[2] !== undefined ? allKeys[ix.accounts[2]] : undefined) ?? allKeys[0];
      const time = tx.blockTime ?? s.blockTime ?? 0;
      if (op === Op.Buy) {
        const solIn = readU64(data, 1);
        const { out, next } = applyBuy(reserves, solIn);
        reserves = next;
        trades.push({
          signature: s.signature, slot: tx.slot, time, side: "buy", trader,
          solAmount: solIn, tokenAmount: out,
          priceAfter: spotPriceSol(reserves.vs, reserves.vt),
          execPrice: out > 0n ? Number(solIn) / 1e9 / (Number(out) / 1e6) : 0,
        });
      } else if (op === Op.Sell) {
        const tokIn = readU64(data, 1);
        const { out, next } = applySell(reserves, tokIn);
        reserves = next;
        trades.push({
          signature: s.signature, slot: tx.slot, time, side: "sell", trader,
          solAmount: out, tokenAmount: tokIn,
          priceAfter: spotPriceSol(reserves.vs, reserves.vt),
          execPrice: tokIn > 0n ? Number(out) / 1e9 / (Number(tokIn) / 1e6) : 0,
        });
      }
    }
  }
  return { trades, reserves, complete };
}

export interface Candle {
  time: number; // bucket start, unix seconds
  open: number; high: number; low: number; close: number;
  volumeTokens: number; // whole tokens
  volumeSol: number;
  trades: number;
}

export const TIMEFRAMES = { "1m": 60, "5m": 300, "1h": 3600, "6h": 21600, "1d": 86400 } as const;
export type Timeframe = keyof typeof TIMEFRAMES;

/** Candles from the trade series; empty buckets carry the last close flat. */
export function buildCandles(trades: Trade[], timeframe: Timeframe, genesisPrice: number): Candle[] {
  if (!trades.length) return [];
  const size = TIMEFRAMES[timeframe];
  const candles: Candle[] = [];
  let lastClose = genesisPrice;
  let bucket = Math.floor(trades[0].time / size) * size;
  const lastBucket = Math.floor(trades[trades.length - 1].time / size) * size;
  let i = 0;
  while (bucket <= lastBucket) {
    const inBucket: Trade[] = [];
    while (i < trades.length && Math.floor(trades[i].time / size) * size === bucket) inBucket.push(trades[i++]);
    if (inBucket.length) {
      const prices = inBucket.map((t) => t.execPrice || t.priceAfter);
      const c: Candle = {
        time: bucket,
        open: prices[0],
        high: Math.max(...prices, ...inBucket.map((t) => t.priceAfter)),
        low: Math.min(...prices, ...inBucket.map((t) => t.priceAfter)),
        close: inBucket[inBucket.length - 1].priceAfter,
        volumeTokens: inBucket.reduce((a, t) => a + Number(t.tokenAmount) / 1e6, 0),
        volumeSol: inBucket.reduce((a, t) => a + Number(t.solAmount) / 1e9, 0),
        trades: inBucket.length,
      };
      candles.push(c);
      lastClose = c.close;
    } else {
      candles.push({ time: bucket, open: lastClose, high: lastClose, low: lastClose, close: lastClose, volumeTokens: 0, volumeSol: 0, trades: 0 });
    }
    bucket += size;
  }
  return candles;
}

/** Genesis spot price (SOL per whole token) before any trade. */
export const GENESIS_PRICE = spotPriceSol(VIRTUAL_SOL, VIRTUAL_TOKEN);
