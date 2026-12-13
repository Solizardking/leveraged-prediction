import bs58 from "bs58";
import { CURVE_PROGRAM_ID, Op } from "@/app/lib/launchpad/program/constants";

/**
 * Create-transaction verification (pass 2, the "everything flows" gate).
 *
 * The register-on-confirm path never trusts the client's word that a
 * launch happened. Given the confirmed signature, the server fetches the
 * transaction and checks, from the chain's own record:
 *
 *  1. the transaction exists and did not error;
 *  2. it contains a top-level CreateCurve instruction to OUR program
 *     (discriminator = Op.CreateCurve);
 *  3. that instruction's accounts are exactly the claimed curve (account
 *     0), creator (account 2) and mint (account 3) — the account order is
 *     fixed by buildCreateCurveIxs / the program's handler;
 *  4. (in registerLaunch) the curve account itself decodes on-chain with
 *     the same mint + creator.
 *
 * This module is pure: it operates on the `getTransaction` JSON shape so
 * it is unit-testable without an RPC.
 */

export interface TxInstructionJson {
  programId: string;
  accounts: number[];
  data: string; // base58, as returned with encoding "json"
}

export interface TransactionJson {
  slot?: number;
  blockTime?: number | null;
  meta?: { err: unknown; loadedAddresses?: { writable?: string[]; readonly?: string[] } } | null;
  transaction?: {
    signatures?: string[];
    message?: {
      accountKeys: string[];
      instructions: TxInstructionJson[];
    };
  };
}

export interface CreateExpectation {
  mint: string;
  curve: string;
  creator: string;
}

export type VerifyCreateResult =
  | { ok: true; slot: number | null; blockTime: number | null }
  | { ok: false; reason: string };

export function verifyCreateTx(tx: TransactionJson | null, expect: CreateExpectation): VerifyCreateResult {
  if (!tx) return { ok: false, reason: "transaction not found" };
  if (tx.meta?.err) return { ok: false, reason: "transaction failed on-chain" };
  const msg = tx.transaction?.message;
  if (!msg) return { ok: false, reason: "transaction has no message" };

  // Full account-key list: static keys, then ALT-loaded addresses in the
  // order the runtime indexes them (writable, then readonly).
  const allKeys = [
    ...msg.accountKeys,
    ...(tx.meta?.loadedAddresses?.writable ?? []),
    ...(tx.meta?.loadedAddresses?.readonly ?? []),
  ];
  const programId = CURVE_PROGRAM_ID.toBase58();
  for (const ix of msg.instructions ?? []) {
    if (ix.programId !== programId) continue;
    let data: Uint8Array;
    try { data = bs58.decode(ix.data ?? ""); } catch { continue; }
    if (data.length === 0 || data[0] !== Op.CreateCurve) continue;
    // CreateCurve account order: [curve, global, creator, mint, custody, custodyAuthority, system, token]
    const acct = (i: number) => allKeys[ix.accounts?.[i] ?? -1];
    if (acct(0) !== expect.curve) return { ok: false, reason: "CreateCurve curve account does not match" };
    if (acct(2) !== expect.creator) return { ok: false, reason: "CreateCurve creator does not match" };
    if (acct(3) !== expect.mint) return { ok: false, reason: "CreateCurve mint does not match" };
    return { ok: true, slot: tx.slot ?? null, blockTime: tx.blockTime ?? null };
  }
  return { ok: false, reason: "no CreateCurve instruction to the Lean curve program in this transaction" };
}
