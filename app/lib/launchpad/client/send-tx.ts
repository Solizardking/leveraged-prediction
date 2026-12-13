"use client";
import {
  ComputeBudgetProgram, Keypair, PublicKey, TransactionInstruction,
  TransactionMessage, VersionedTransaction, type Connection,
} from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";

/**
 * Transaction pipeline: build a v0 transaction from instructions, simulate
 * to size compute units, attach a percentile-based priority fee, then hand
 * the UNSIGNED transaction to the user's wallet to sign and send. The app
 * never signs with anything but ephemeral launch keypairs the flow itself
 * created in this tab (mint / custody / curve / position).
 */
export async function buildAndSend(args: {
  connection: Connection;
  wallet: WalletContextState;
  ixs: TransactionInstruction[];
  extraSigners?: Keypair[];
  feePayer?: PublicKey;
}): Promise<string> {
  const { connection, wallet, ixs } = args;
  if (!wallet.publicKey || !wallet.signTransaction) throw new Error("wallet not connected");
  const payer = args.feePayer ?? wallet.publicKey;
  const { blockhash } = await connection.getLatestBlockhash("confirmed");

  const compile = (extra: TransactionInstruction[]) =>
    new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: extra })
      .compileToV0Message();

  // 1) simulate the bare tx to size compute units
  let units = 400_000;
  try {
    const sim = await connection.simulateTransaction(new VersionedTransaction(compile(ixs)), {
      sigVerify: false, replaceRecentBlockhash: true,
    });
    if (sim.value.unitsConsumed) units = Math.max(50_000, Math.ceil(sim.value.unitsConsumed * 1.25) + 5_000);
    if (sim.value.err) throw new Error(`simulation failed: ${JSON.stringify(sim.value.err)} — ${(sim.value.logs ?? []).slice(-3).join(" | ")}`);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("simulation failed")) throw e;
    // RPC hiccup during simulation: proceed with the default budget.
  }

  // 2) priority fee: 75th percentile of recent fees, clamped like production
  let microLamports = 50_000;
  try {
    const fees = await connection.getRecentPrioritizationFees();
    const sorted = fees.map((f) => f.prioritizationFee).filter((f) => f > 0).sort((a, b) => a - b);
    if (sorted.length) {
      microLamports = Math.min(2_000_000, Math.max(20_000, sorted[Math.floor(sorted.length * 0.75)]));
    }
  } catch { /* fallback stands */ }

  const budgeted = [
    ComputeBudgetProgram.setComputeUnitLimit({ units }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
    ...ixs,
  ];
  const tx = new VersionedTransaction(compile(budgeted));
  if (args.extraSigners?.length) tx.sign(args.extraSigners);
  const signed = await wallet.signTransaction(tx);
  const sig = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false, maxRetries: 3 });
  const latest = await connection.getLatestBlockhash("confirmed");
  await connection.confirmTransaction({ signature: sig, ...latest }, "confirmed");
  return sig;
}
