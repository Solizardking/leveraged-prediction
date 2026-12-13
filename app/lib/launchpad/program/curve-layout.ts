import { PublicKey } from "@solana/web3.js";
import { CURVE_LEN, CURVE_LEN_LEGACY, CurveStatus, type CurveStatusName } from "./constants";

/**
 * Account layouts for our curve program.
 * Offsets are the program's own (Curve.lean C_* / G_* constants) and match
 * what the deployed program writes; the decoder accepts both the current
 * 536-byte curve account and the legacy 408-byte one.
 */

const u64 = (d: Uint8Array, off: number): bigint =>
  new DataView(d.buffer, d.byteOffset, d.byteLength).getBigUint64(off, true);
const key = (d: Uint8Array, off: number): PublicKey => new PublicKey(d.subarray(off, off + 32));
const isZeroKey = (d: Uint8Array, off: number): boolean => d.subarray(off, off + 32).every((b) => b === 0);

export interface GlobalState {
  authority: PublicKey;
  feeRecipient: PublicKey;
  migrationFee: bigint;
  minLiquidity: bigint;
  graduationThreshold: bigint;
  crankTopup: bigint;
  cpmmProgram: PublicKey;
  cpmmAuthority: PublicKey;
  cpmmConfig: PublicKey;
}

export function decodeGlobal(data: Uint8Array): GlobalState {
  if (data.length !== 192) throw new Error(`global account must be 192 bytes, got ${data.length}`);
  return {
    authority: key(data, 0),
    feeRecipient: key(data, 32),
    migrationFee: u64(data, 64),
    minLiquidity: u64(data, 72),
    graduationThreshold: u64(data, 80),
    crankTopup: u64(data, 88),
    cpmmProgram: key(data, 96),
    cpmmAuthority: key(data, 128),
    cpmmConfig: key(data, 160),
  };
}

export interface CurveState {
  address: PublicKey;
  legacy: boolean;
  mint: PublicKey;
  creator: PublicKey;
  /** Virtual token reserves (base units). */
  vt: bigint;
  /** Virtual SOL reserves (lamports). */
  vs: bigint;
  /** Real token reserves remaining in custody (base units). */
  rt: bigint;
  /** Real SOL collected (lamports). */
  rs: bigint;
  total: bigint;
  complete: boolean;
  settled: boolean;
  status: CurveStatusName;
  venue: number;
  pool: PublicKey | null;
  custody: PublicKey;
  custodyAuthority: PublicKey;
  bump: number;
  fee: bigint;
  minLiq: bigint;
  grad: bigint;
  /** Lamports locked in the curve account at creation (rent floor). */
  floor: bigint;
  topup: bigint;
  feeRecipient: PublicKey;
  solPool: bigint;
  tokPool: bigint;
  leftover: bigint;
  sold: bigint;
  /** 536-byte curves pin the Global + venue triple they were created under. */
  global: PublicKey | null;
  cpmm: PublicKey | null;
  cpmmAuthority: PublicKey | null;
  cpmmConfig: PublicKey | null;
}

export function decodeCurve(address: PublicKey, data: Uint8Array): CurveState {
  if (data.length !== CURVE_LEN && data.length !== CURVE_LEN_LEGACY) {
    throw new Error(`curve account must be ${CURVE_LEN} bytes (or legacy ${CURVE_LEN_LEGACY}), got ${data.length}`);
  }
  const legacy = data.length === CURVE_LEN_LEGACY;
  const statusIdx = Number(u64(data, 120));
  return {
    address,
    legacy,
    mint: key(data, 0),
    creator: key(data, 32),
    vt: u64(data, 64),
    vs: u64(data, 72),
    rt: u64(data, 80),
    rs: u64(data, 88),
    total: u64(data, 96),
    complete: u64(data, 104) === 1n,
    settled: u64(data, 112) === 1n,
    status: CurveStatus[statusIdx] ?? (`unknown(${statusIdx})` as CurveStatusName),
    venue: Number(u64(data, 128)),
    pool: isZeroKey(data, 136) ? null : key(data, 136),
    custody: key(data, 168),
    custodyAuthority: key(data, 200),
    bump: Number(u64(data, 232)),
    fee: u64(data, 240),
    minLiq: u64(data, 248),
    grad: u64(data, 256),
    floor: u64(data, 264),
    topup: u64(data, 272),
    feeRecipient: key(data, 280),
    solPool: u64(data, 312),
    tokPool: u64(data, 320),
    leftover: u64(data, 328),
    sold: u64(data, 336),
    global: legacy ? null : key(data, 408),
    cpmm: legacy ? null : key(data, 440),
    cpmmAuthority: legacy ? null : key(data, 472),
    cpmmConfig: legacy ? null : key(data, 504),
  };
}

export interface PositionState {
  address: PublicKey;
  curve: PublicKey;
  user: PublicKey;
  /** Token base units held as a position claim. */
  balance: bigint;
}

export function decodePosition(address: PublicKey, data: Uint8Array): PositionState {
  if (data.length !== 72) throw new Error(`position account must be 72 bytes, got ${data.length}`);
  return { address, curve: key(data, 0), user: key(data, 32), balance: u64(data, 64) };
}

export interface TokenMetadata {
  name: string;
  symbol: string;
  uri: string;
}

/** Metaplex metadata account: strings start at offset 65, each u32-length-prefixed. */
export function decodeMetadata(data: Uint8Array): TokenMetadata {
  let off = 65;
  const readStr = (): string => {
    const len = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(off, true);
    off += 4;
    const s = new TextDecoder().decode(data.subarray(off, off + len)).replace(/\0+$/, "").trim();
    off += len;
    return s;
  };
  return { name: readStr(), symbol: readStr(), uri: readStr() };
}
