import { Connection, PublicKey, type Commitment } from "@solana/web3.js";
import { CURVE_LEN, CURVE_LEN_LEGACY, CURVE_PROGRAM_ID, GLOBAL_ADDRESS, METADATA_PROGRAM_ID } from "./constants";
import { decodeCurve, decodeGlobal, decodeMetadata, decodePosition, type CurveState, type GlobalState, type PositionState, type TokenMetadata } from "./curve-layout";

/**
 * Our RPC access layer.
 *
 * Two halves:
 *  - a web3.js Connection for building/sending/simulating transactions;
 *  - a thin JSON-RPC client for reads, which ALWAYS sends
 *    `maxSupportedTransactionVersion: 1` when fetching transactions.
 *    The legacy lean.trading coin page broke ("Launch not found") because
 *    its transaction fetch omitted that parameter and the RPC refused
 *    versioned transactions; it is not optional here.
 */

/**
 * Mainnet RPC endpoints for the Curve program reads.
 *
 * Server-side `LAUNCHPAD_RPC_URLS` (comma-separated) wins when set — it is
 * never inlined into the client bundle, so a deployment can point the
 * server at its own endpoint without shipping it to browsers. The client
 * falls back to `NEXT_PUBLIC_RPC_URL`, then to keyless public mainnet
 * endpoints. Keyed RPC URLs must never be embedded here.
 */
export const RPC_URLS: string[] = (
  process.env.LAUNCHPAD_RPC_URLS ??
  process.env.NEXT_PUBLIC_RPC_URL ??
  "https://solana-rpc.publicnode.com,https://solana.publicnode.com"
).split(",").map((s) => s.trim()).filter(Boolean);

let connection: Connection | null = null;
export function getConnection(): Connection {
  if (!connection) {
    connection = new Connection(RPC_URLS[0], { commitment: "confirmed" });
  }
  return connection;
}

export class RpcError extends Error {
  rpcError?: unknown;
}

let sticky = 0;
export async function rpcCall<T>(method: string, params: unknown[], timeoutMs = 15_000): Promise<T> {
  let lastErr: unknown;
  // All methods rotate across endpoints, getProgramAccounts included: some
  // public endpoints refuse GPA ("indexed requests require a token"), and
  // pinning GPA to one endpoint made the whole launches feed invisible
  // when that endpoint refused — the legacy-curve invisibility bug.
  const order = RPC_URLS.map((_, i) => (sticky + i) % RPC_URLS.length);
  for (const idx of order) {
    const url = RPC_URLS[idx];
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      const body = (await res.json().catch(() => ({ error: { message: `HTTP ${res.status}` } }))) as {
        result?: T; error?: { message: string };
      };
      if (body.error) {
        const e = new RpcError(`${new URL(url).host}: ${body.error.message}`);
        e.rpcError = body.error;
        throw e;
      }
      if (method !== "getProgramAccounts") sticky = idx;
      return body.result as T;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

interface AccountInfoJson {
  lamports: number;
  owner: string;
  executable: boolean;
  rentEpoch?: number;
  data: [string, string];
}

const b64ToBytes = (s: string): Uint8Array =>
  Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function getAccountBytes(address: PublicKey, commitment: Commitment = "confirmed"): Promise<Uint8Array | null> {
  const r = await rpcCall<{ value: AccountInfoJson | null }>("getAccountInfo", [
    address.toBase58(),
    { encoding: "base64", commitment },
  ]);
  return r.value ? b64ToBytes(r.value.data[0]) : null;
}

/**
 * Fetch a full transaction as JSON. Like every transaction fetch in this
 * app it sends `maxSupportedTransactionVersion: 1` — omitting it is what
 * broke the legacy coin page on versioned transactions.
 */
export async function getTransactionJson(signature: string): Promise<import("@/app/lib/launchpad/server/verify-create").TransactionJson | null> {
  return rpcCall("getTransaction", [
    signature,
    { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 },
  ]);
}

export async function getGlobal(): Promise<GlobalState> {
  const bytes = await getAccountBytes(GLOBAL_ADDRESS);
  if (!bytes) throw new Error("Global account not found");
  return decodeGlobal(bytes);
}

export async function getCurve(address: PublicKey): Promise<CurveState | null> {
  const bytes = await getAccountBytes(address);
  return bytes ? decodeCurve(address, bytes) : null;
}

export async function getCurveByMint(mint: PublicKey): Promise<CurveState | null> {
  const all = await listCurves();
  return all.find((c) => c.mint.equals(mint)) ?? null;
}

/**
 * Every curve account owned by the program (the launches feed source).
 * BOTH layouts are scanned — current 536 B and legacy pre-upgrade 408 B —
 * and each size query is independently fault-tolerant: if one fails, the
 * other still surfaces its curves (a failed 536 query must never hide the
 * legacy fleet, and vice versa). Only if both fail does this throw, so
 * the listener can report an honest indexer error. GPA scans return every
 * live account the program owns, so coverage reaches back to the deploy
 * slot (PROGRAM_DEPLOY_SLOT) by construction — there is no slot filter.
 * Display note: NO mint-suffix filtering happens here or anywhere in the
 * read path — LEAN/PQ is a creation rule for new site launches only.
 */
export async function listCurves(): Promise<CurveState[]> {
  type Rows = Array<{ pubkey: string; account: AccountInfoJson }>;
  const bySize = (size: number) => rpcCall<Rows>("getProgramAccounts", [
    CURVE_PROGRAM_ID.toBase58(),
    { encoding: "base64", commitment: "confirmed", filters: [{ dataSize: size }] },
  ]);
  const [cur, leg] = await Promise.allSettled([bySize(CURVE_LEN), bySize(CURVE_LEN_LEGACY)]);
  if (cur.status === "rejected" && leg.status === "rejected") throw cur.reason;
  const rows: Rows = [
    ...(cur.status === "fulfilled" ? cur.value : []),
    ...(leg.status === "fulfilled" ? leg.value : []),
  ];
  const out: CurveState[] = [];
  for (const row of rows) {
    try {
      out.push(decodeCurve(new PublicKey(row.pubkey), b64ToBytes(row.account.data[0])));
    } catch { /* not a curve account (e.g. the Global) */ }
  }
  return out;
}

export function metadataAddress(mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    METADATA_PROGRAM_ID,
  )[0];
}

export async function getMetadata(mint: PublicKey): Promise<TokenMetadata | null> {
  const bytes = await getAccountBytes(metadataAddress(mint)).catch(() => null);
  if (!bytes) return null;
  try { return decodeMetadata(bytes); } catch { return null; }
}

export function custodyAddress(curve: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([Buffer.from("cust"), curve.toBuffer()], CURVE_PROGRAM_ID);
}

/** A user's position account for a curve, if one has been created. */
export async function findPosition(curve: PublicKey, user: PublicKey, mint?: PublicKey): Promise<PositionState | null> {
  const byField0 = (field0: PublicKey) => rpcCall<Array<{ pubkey: string; account: AccountInfoJson }>>("getProgramAccounts", [
    CURVE_PROGRAM_ID.toBase58(),
    {
      encoding: "base64",
      commitment: "confirmed",
      filters: [
        { dataSize: 72 },
        { memcmp: { offset: 0, bytes: field0.toBase58() } },
        { memcmp: { offset: 32, bytes: user.toBase58() } },
      ],
    },
  ]);
  const r = await byField0(curve);
  if (r.length) return decodePosition(new PublicKey(r[0].pubkey), b64ToBytes(r[0].account.data[0]));
  // Legacy fallback: positions created by the pre-upgrade program store
  // the MINT at offset 0 instead of the curve address (verified on-chain
  // against the one live legacy position). Look those up by mint so the
  // balance at least displays; whether the current program accepts a
  // sell against such a position is decided by pre-sign simulation, and
  // the UI says so on legacy curves.
  if (mint) {
    const legacy = await byField0(mint).catch(() => []);
    if (legacy.length) return decodePosition(new PublicKey(legacy[0].pubkey), b64ToBytes(legacy[0].account.data[0]));
  }
  return null;
}

export async function getTokenBalance(owner: PublicKey, mint: PublicKey): Promise<bigint> {
  const r = await rpcCall<{ value: Array<{ account: { data: { parsed: { info: { tokenAmount: { amount: string } } } } } }> }>(
    "getTokenAccountsByOwner",
    [owner.toBase58(), { mint: mint.toBase58() }, { encoding: "jsonParsed", commitment: "confirmed" }],
  ).catch(() => ({ value: [] as never[] }));
  let total = 0n;
  for (const v of r.value ?? []) {
    total += BigInt(v.account.data.parsed.info.tokenAmount.amount);
  }
  return total;
}
