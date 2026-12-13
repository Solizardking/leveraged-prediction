import { promises as fs } from "fs";
import path from "path";

/**
 * App data models — the reference backend's shapes (Coin, CoinStatus trade
 * records, User, chat messages), re-implemented over a small JSON document
 * store. On-chain state is the source of truth for curves; this store only
 * holds what the chain can't say: chat, profiles, tape-mint intents, and
 * the listener's index cache.
 */

export interface CoinRecord {
  mint: string;
  curve: string;
  creator: string;
  name: string;
  ticker: string;
  description: string;
  image: string;
  metadataUri: string;
  venue: "native" | "tape";
  /** True for pre-upgrade 408 B curve accounts (legacy layout). */
  legacy?: boolean;
  createdAt: number; // unix seconds
  /** Socials carried from the launch form / metadata (listener may fill these too). */
  website?: string;
  twitter?: string;
  telegram?: string;
  discord?: string;
  /** Set only when the record came through register-on-confirm chain verification. */
  verified?: boolean;
  launchSignature?: string;
  /** Last indexed curve snapshot (lamports / base units as decimal strings). */
  snapshot?: {
    rs: string; rt: string; vs: string; vt: string;
    complete: boolean; status: string; priceSol: number; updatedAt: number;
  };
}

export interface TradeRecord {
  mint: string;
  holder: string;
  time: number;
  tokenAmount: string;
  lamportAmount: string;
  direction: "buy" | "sell";
  price: number;
  tx: string;
}

export interface UserRecord {
  wallet: string;
  username: string;
  bio: string;
  img: string;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  mint: string;
  sender: string;
  msg: string;
  img: string;
  parentId: string | null;
  createdAt: number;
}

interface Db {
  coins: Record<string, CoinRecord>;
  trades: TradeRecord[];
  users: Record<string, UserRecord>;
  messages: ChatMessage[];
  nonces: Record<string, { nonce: string; expires: number }>;
  sessions: Record<string, { wallet: string; expires: number }>;
  tapeMints: Record<string, { secretKey: number[]; suffix: string; createdAt: number; used: boolean }>;
}

const EMPTY: Db = { coins: {}, trades: [], users: {}, messages: [], nonces: {}, sessions: {}, tapeMints: {} };
const dbFile = () => path.join(process.cwd(), process.env.LAUNCHPAD_DATA_DIR ?? ".launchpad-data", "db.json");

let cache: Db | null = null;
let writeChain: Promise<void> = Promise.resolve();

export async function loadDb(): Promise<Db> {
  if (cache) return cache;
  try {
    const raw = await fs.readFile(dbFile(), "utf8");
    cache = { ...EMPTY, ...(JSON.parse(raw) as Db) };
  } catch {
    cache = structuredClone(EMPTY);
  }
  return cache;
}

export function saveDb(): Promise<void> {
  writeChain = writeChain.then(async () => {
    const db = await loadDb();
    await fs.mkdir(path.dirname(dbFile()), { recursive: true });
    const tmp = `${dbFile()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(db));
    await fs.rename(tmp, dbFile());
  });
  return writeChain;
}

export async function upsertCoin(coin: CoinRecord): Promise<void> {
  const db = await loadDb();
  db.coins[coin.mint] = { ...db.coins[coin.mint], ...coin };
  await saveDb();
}

export async function getCoin(mint: string): Promise<CoinRecord | null> {
  const db = await loadDb();
  return db.coins[mint] ?? null;
}

export async function allCoins(): Promise<CoinRecord[]> {
  const db = await loadDb();
  return Object.values(db.coins).sort((a, b) => b.createdAt - a.createdAt);
}
