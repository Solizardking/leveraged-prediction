/**
 * Pure helpers for the animated faucet claim (tested in
 * tests/faucet-claim-anim.test.ts). Ported in spirit from pump-hybrid's
 * frontend/src/faucet/anim.ts: a pool tank, a tap with idle / pour / dry
 * modes, and display formatters — adapted from a SOL pool balance to
 * Lever's first-100 claims counter.
 */

export type TapMode = "idle" | "pour" | "dry";

export type FaucetClaimPhase =
  | "idle"
  | "claiming"
  | "success"
  | "partial"
  | "error";

export type FaucetClaimView =
  | "connect"
  | "eligible"
  | "claiming"
  | "success"
  | "partial"
  | "claimed"
  | "full"
  | "error";

/** Tank fill 0..1: how much of the first-100 claim pool is still left. */
export function tankLevel(
  claimsRemaining: number | null | undefined,
  claimCap: number | null | undefined,
): number {
  if (claimsRemaining == null || claimCap == null || !(claimCap > 0)) return 0;
  return Math.min(1, Math.max(0, claimsRemaining / claimCap));
}

export function tapMode(o: {
  pouring: boolean;
  full: boolean;
}): TapMode {
  if (o.pouring) return "pour";
  if (o.full) return "dry";
  return "idle";
}

export function claimsRemainingLabel(
  claimsRemaining: number | null | undefined,
  claimCap: number | null | undefined,
): string {
  if (claimsRemaining == null || claimCap == null) return "Checking claims…";
  if (claimsRemaining <= 0) return "The first 100 claims are gone";
  return `${claimsRemaining} of ${claimCap} claims left`;
}

export interface FaucetClaimViewInput {
  connected: boolean;
  phase: FaucetClaimPhase;
  alreadyClaimed: boolean | null;
  claimsRemaining: number | null;
}

/**
 * Which face the claim panel shows. A finished claim (success / partial /
 * error) outranks the polled status until the user dismisses it; after
 * that the on-chain receipt ("claimed") and the cap ("full") take over.
 */
export function claimViewState(input: FaucetClaimViewInput): FaucetClaimView {
  if (!input.connected) return "connect";
  if (input.phase === "claiming") return "claiming";
  if (input.phase === "success") return "success";
  if (input.phase === "partial") return "partial";
  if (input.phase === "error") return "error";
  if (input.alreadyClaimed) return "claimed";
  if (input.claimsRemaining !== null && input.claimsRemaining <= 0) {
    return "full";
  }
  return "eligible";
}

export type ClaimStepState = "pending" | "active" | "complete" | "error";

export interface ClaimStep {
  label: string;
  state: ClaimStepState;
}

export interface ClaimOutcome {
  added: { sol: number; usdc: number };
  failures: { sol: string | null; usdc: string | null };
}

const STEP_LABELS = [
  "Checking eligibility",
  "Minting test USDC",
  "Sending devnet SOL",
] as const;

/**
 * Progress steps for the claim sequence. While the request is in flight
 * the active step advances on elapsed time (the server runs the steps in
 * this order), but a step is only marked complete from the real outcome:
 * success completes all three, a SOL-only failure completes the mint and
 * errors the SOL step, and an error fails the eligibility step (every
 * refusal — already claimed, cap reached, cooldown — happens there).
 */
export function claimSteps(
  phase: FaucetClaimPhase,
  elapsedMs: number,
  outcome: ClaimOutcome | null,
): ClaimStep[] {
  const states: ClaimStepState[] = ["pending", "pending", "pending"];
  if (phase === "claiming") {
    const active = elapsedMs < 1_500 ? 0 : elapsedMs < 4_500 ? 1 : 2;
    for (let i = 0; i < active; i += 1) states[i] = "complete";
    states[active] = "active";
  } else if (phase === "success") {
    states.fill("complete");
  } else if (phase === "partial") {
    states[0] = "complete";
    states[1] = "complete";
    states[2] = outcome?.failures.sol ? "error" : "complete";
  } else if (phase === "error") {
    states[0] = "error";
  }
  return STEP_LABELS.map((label, i) => ({ label, state: states[i] }));
}

export function formatClaimUsdc(n: number): string {
  return `$${n.toFixed(2)}`;
}

export function formatClaimSol(n: number): string {
  return `${n.toFixed(2)} SOL`;
}

export function solscanTxUrl(signature: string): string {
  return `https://solscan.io/tx/${signature}?cluster=devnet`;
}
