/**
 * Curve pricing math — a faithful port of the program's own quotes
 * (Curve.lean `quoteBuy` / `quoteSell` / `plan`). Pool-favouring: the new
 * virtual reserve is rounded UP (ceiling division), so vs*vt never
 * decreases and displayed quotes match what the program will execute.
 */

const ceilDiv = (a: bigint, b: bigint): bigint => (a + b - 1n) / b;

/** Tokens out for `solIn` lamports in, capped at real reserves. */
export function quoteBuy(vs: bigint, vt: bigint, realTok: bigint, solIn: bigint): bigint {
  if (solIn <= 0n) return 0n;
  const newVs = vs + solIn;
  const newVt = ceilDiv(vs * vt, newVs);
  const t = vt - newVt;
  return t > realTok ? realTok : t;
}

/** Lamports out for `tokIn` token base units in. */
export function quoteSell(vs: bigint, vt: bigint, tokIn: bigint): bigint {
  if (tokIn <= 0n) return 0n;
  const newVt = vt + tokIn;
  const newVs = ceilDiv(vs * vt, newVt);
  return vs - newVs;
}

/** Spot price in lamports per token base unit, as a float for display. */
export function spotPriceLamports(vs: bigint, vt: bigint): number {
  if (vt === 0n) return 0;
  return Number(vs) / Number(vt);
}

/** Spot price in SOL per whole token (6 decimals). */
export function spotPriceSol(vs: bigint, vt: bigint): number {
  return spotPriceLamports(vs, vt) * 1e6 / 1e9;
}

/** Market cap in lamports implied by the spot price over the full supply. */
export function marketCapLamports(vs: bigint, vt: bigint, totalBaseUnits: bigint): bigint {
  if (vt === 0n) return 0n;
  return (vs * totalBaseUnits) / vt;
}

/** Graduation progress 0..1: real SOL collected vs the curve's threshold. */
export function graduationProgress(rs: bigint, grad: bigint): number {
  if (grad <= 0n) return 0;
  const p = Number(rs) / Number(grad);
  return p > 1 ? 1 : p;
}

/**
 * Settlement plan (program `plan`): what a completed curve will send to the
 * Raydium pool. Returns null when the curve is not admissible yet.
 */
export function settlementPlan(
  c: { fee: bigint; minLiq: bigint; topup: bigint; rs: bigint; vs: bigint; vt: bigint; rt: bigint },
): { solPool: bigint; tokPool: bigint } | null {
  if (c.fee < c.topup) return null;
  if (c.rs < c.fee + c.minLiq) return null;
  if (c.vs <= 0n) return null;
  const solPool = c.rs - c.fee;
  const tokPool = (solPool * c.vt) / c.vs;
  if (tokPool <= 0n || tokPool > c.rt) return null;
  return { solPool, tokPool };
}

/** Apply a trade to virtual/real reserves; used by history + replay. */
export interface CurveReserves { vs: bigint; vt: bigint; rs: bigint; rt: bigint }
export function applyBuy(r: CurveReserves, solIn: bigint): { out: bigint; next: CurveReserves } {
  const out = quoteBuy(r.vs, r.vt, r.rt, solIn);
  return { out, next: { vs: r.vs + solIn, vt: r.vt - out, rs: r.rs + solIn, rt: r.rt - out } };
}
export function applySell(r: CurveReserves, tokIn: bigint): { out: bigint; next: CurveReserves } {
  const out = quoteSell(r.vs, r.vt, tokIn);
  return { out, next: { vs: r.vs - out, vt: r.vt + tokIn, rs: r.rs - out, rt: r.rt + tokIn } };
}
