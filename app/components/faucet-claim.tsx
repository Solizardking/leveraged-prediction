"use client";

import { useEffect, useRef, useState } from "react";
import {
  claimSteps,
  claimViewState,
  claimsRemainingLabel,
  formatClaimSol,
  formatClaimUsdc,
  solscanTxUrl,
  tankLevel,
  tapMode,
  type FaucetClaimPhase,
  type TapMode,
} from "@/app/components/faucet-claim-anim";
import {
  SOLANA_DEVNET_FAUCET_URL,
  type FaucetResult,
} from "@/app/hooks/use-devnet-faucet";

/**
 * Animated faucet claim for new users, modeled on pump-hybrid's faucet
 * (frontend/src/faucet on feat/faucet-anim): a pool tank that drains as
 * claims are used, a tap that drips while idle, pours coins into a wallet
 * cup on a successful claim, and sputters dry when the pool is gone.
 * Here the tank tracks Lever's first-100 claims counter instead of a SOL
 * pool balance, and the pour celebrates test USDC + devnet SOL.
 */
function FaucetClaimAnim({
  mode,
  level,
  burst,
  plusLabel,
}: {
  mode: TapMode;
  level: number;
  burst: number;
  plusLabel: string;
}) {
  const fillH = Math.round(150 * level);
  return (
    <div className={`cfx m-${mode}`} aria-hidden="true">
      <svg viewBox="0 0 320 260" className="cfx-svg">
        <defs>
          <clipPath id="cfx-tank">
            <rect x="22" y="32" width="86" height="156" rx="12" />
          </clipPath>
          <linearGradient id="cfx-liq" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="cfx-liq-a" />
            <stop offset="1" className="cfx-liq-b" />
          </linearGradient>
          <linearGradient id="cfx-metal" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="cfx-metal-a" />
            <stop offset="1" className="cfx-metal-b" />
          </linearGradient>
        </defs>
        {/* tank: claims remaining */}
        <g clipPath="url(#cfx-tank)">
          <rect
            x="22"
            y={188 - fillH}
            width="86"
            height={fillH}
            fill="url(#cfx-liq)"
            className="cfx-liquid"
          />
          {fillH > 0 && (
            <path
              className="cfx-wave"
              d={`M-60 ${188 - fillH} q 15 -6 30 0 t 30 0 t 30 0 t 30 0 t 30 0 t 30 0 t 30 0 t 30 0 V ${192 - fillH} H -60 Z`}
            />
          )}
          <circle className="cfx-bubble b1" cx="44" cy="180" r="2.5" />
          <circle className="cfx-bubble b2" cx="70" cy="184" r="2" />
          <circle className="cfx-bubble b3" cx="92" cy="182" r="1.8" />
        </g>
        <rect
          x="22"
          y="32"
          width="86"
          height="156"
          rx="12"
          fill="none"
          className="cfx-tank-frame"
        />
        <text x="65" y="212" textAnchor="middle" className="cfx-label">
          CLAIMS LEFT
        </text>
        <text x="65" y="22" textAnchor="middle" className="cfx-pct">
          {`${Math.round(level * 100)}%`}
        </text>
        {/* pipe + tap */}
        <rect x="106" y="58" width="104" height="14" rx="4" fill="url(#cfx-metal)" />
        <g className="cfx-tap">
          <rect x="200" y="50" width="34" height="28" rx="6" fill="url(#cfx-metal)" className="cfx-tap-body" />
          <rect x="210" y="76" width="14" height="22" rx="3" fill="url(#cfx-metal)" className="cfx-tap-body" />
          <g className="cfx-handle">
            <rect x="214" y="36" width="6" height="14" className="cfx-handle-stem" />
            <rect x="198" y="30" width="38" height="8" rx="4" className="cfx-handle-bar" />
          </g>
        </g>
        {/* idle drip */}
        <circle className="cfx-drip" cx="217" cy="102" r="4" />
        {/* pour: USDC coins */}
        <g className="cfx-pour" key={`p${burst}`}>
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <g
              key={i}
              className="cfx-coin"
              style={{ animationDelay: `${i * 0.16}s` }}
            >
              <circle cx={213 + (i % 3) * 4} cy="104" r="7" className="cfx-coin-body" />
              <text x={213 + (i % 3) * 4} y="108" textAnchor="middle" className="cfx-coin-t">
                $
              </text>
            </g>
          ))}
          <rect className="cfx-stream" x="213" y="98" width="8" height="96" rx="4" />
        </g>
        {/* dry sputter */}
        <g className="cfx-dry">
          <circle className="cfx-puff p1" cx="217" cy="104" r="3" />
          <circle className="cfx-puff p2" cx="217" cy="104" r="2.5" />
          <circle className="cfx-puff p3" cx="217" cy="104" r="2" />
        </g>
        {/* wallet cup */}
        <g className="cfx-cup">
          <path
            d="M182 198 h70 l-8 46 h-54 z"
            className="cfx-cup-body"
            strokeLinejoin="round"
          />
          <rect x="190" y="226" width="54" height="10" rx="3" className="cfx-cup-fill" />
          <text x="217" y="222" textAnchor="middle" className="cfx-label">
            WALLET
          </text>
        </g>
        <g className="cfx-splash" key={`s${burst}`}>
          <circle cx="217" cy="198" r="3" />
          <circle cx="217" cy="198" r="2.5" />
          <circle cx="217" cy="198" r="2" />
          <circle cx="217" cy="198" r="2.5" />
        </g>
      </svg>
      {burst > 0 && (
        <div className="cfx-plus" key={`c${burst}`}>
          {plusLabel}
        </div>
      )}
    </div>
  );
}

export interface FaucetClaimProps {
  walletAddress: string | null;
  targetSol: number | null;
  targetUsdc: number | null;
  claimCap: number;
  claimsRemaining: number | null;
  alreadyClaimed: boolean | null;
  phase: FaucetClaimPhase;
  lastResult: FaucetResult | null;
  error: string | null;
  onClaim(): void;
  onConnect(): void;
  onDismissClaim(): void;
}

export function FaucetClaim({
  walletAddress,
  targetSol,
  targetUsdc,
  claimCap,
  claimsRemaining,
  alreadyClaimed,
  phase,
  lastResult,
  error,
  onClaim,
  onConnect,
  onDismissClaim,
}: FaucetClaimProps) {
  const view = claimViewState({
    connected: Boolean(walletAddress),
    phase,
    alreadyClaimed,
    claimsRemaining,
  });
  const [burst, setBurst] = useState(0);
  const [pouring, setPouring] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const startedAt = useRef<number | null>(null);
  const pourTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (phase === "claiming") {
      startedAt.current = Date.now();
      const interval = setInterval(
        () => setElapsedMs(Date.now() - (startedAt.current ?? Date.now())),
        200,
      );
      return () => {
        clearInterval(interval);
        setElapsedMs(0);
      };
    }
    if (phase === "success" || phase === "partial") {
      // Deferred so the celebration state lands as a fresh render pass,
      // not synchronously inside the effect.
      const kick = setTimeout(() => {
        setBurst((count) => count + 1);
        setPouring(true);
        clearTimeout(pourTimer.current);
        pourTimer.current = setTimeout(() => setPouring(false), 2_400);
      }, 0);
      return () => clearTimeout(kick);
    }
    return undefined;
  }, [phase]);

  useEffect(() => () => clearTimeout(pourTimer.current), []);

  const level = tankLevel(claimsRemaining, claimCap);
  const mode = tapMode({
    // The tap pours for the whole claim; the `pouring` state only extends
    // the pour into the post-success celebration window.
    pouring: pouring || phase === "claiming",
    full: claimsRemaining !== null && claimsRemaining <= 0,
  });
  const steps = claimSteps(phase, elapsedMs, lastResult);
  const claimAmountUsdc = targetUsdc ?? 100;
  const claimAmountSol = targetSol ?? 0.1;
  const addedUsdc = lastResult?.added.usdc ?? 0;
  const addedSol = lastResult?.added.sol ?? 0;
  const txSignature = lastResult?.signatures?.usdc ?? lastResult?.signatures?.sol ?? null;
  const plusLabel = `+${formatClaimUsdc(addedUsdc > 0 ? addedUsdc : claimAmountUsdc)}`;

  return (
    <div className="faucet-claim">
      <FaucetClaimAnim mode={mode} level={level} burst={burst} plusLabel={plusLabel} />
      <p className="faucet-claim-remaining num" role="status">
        {claimsRemainingLabel(claimsRemaining, claimCap)}
      </p>

      {view === "connect" && (
        <>
          <p className="faucet-claim-copy">
            New wallets get starter funds: {formatClaimUsdc(claimAmountUsdc)} test
            USDC + {formatClaimSol(claimAmountSol)} — one claim per wallet,
            first {claimCap} wallets only.
          </p>
          <button className="session-fund" onClick={onConnect} type="button">
            Connect wallet to claim
          </button>
        </>
      )}

      {view === "eligible" && (
        <>
          <p className="faucet-claim-copy">
            New here? Claim your starter funds —{" "}
            {formatClaimUsdc(claimAmountUsdc)} test USDC +{" "}
            {formatClaimSol(claimAmountSol)}, straight to your wallet.
          </p>
          <button className="session-fund faucet-claim-button" onClick={onClaim} type="button">
            Claim {formatClaimUsdc(claimAmountUsdc)} USDC + {formatClaimSol(claimAmountSol)}
          </button>
        </>
      )}

      {view === "claiming" && (
        <>
          <ol className="faucet-claim-steps" aria-label="Claim progress">
            {steps.map((step) => (
              <li key={step.label} className={step.state}>
                <span className="faucet-claim-step-dot" aria-hidden="true" />
                <span>{step.label}</span>
                <em>
                  {step.state === "complete"
                    ? "Done"
                    : step.state === "active"
                      ? "Working…"
                      : step.state === "error"
                        ? "Failed"
                        : "Waiting"}
                </em>
              </li>
            ))}
          </ol>
          <button className="session-fund" disabled type="button">
            Opening the tap…
          </button>
        </>
      )}

      {view === "success" && (
        <>
          <p className="faucet-claim-copy success" role="status">
            {addedUsdc > 0 || addedSol > 0
              ? `You're funded: ${formatClaimUsdc(addedUsdc)} test USDC + ${formatClaimSol(addedSol)} landed in your wallet.`
              : "You're funded: your starter balances were already at the target."}
          </p>
          {txSignature ? (
            <a
              className="faucet-claim-tx"
              href={solscanTxUrl(txSignature)}
              target="_blank"
              rel="noreferrer"
            >
              View transaction
            </a>
          ) : null}
          <button className="session-fund" onClick={onDismissClaim} type="button">
            Continue
          </button>
        </>
      )}

      {view === "partial" && (
        <>
          <p className="faucet-claim-copy warning" role="alert">
            Your test USDC minted, but the devnet SOL airdrop failed — grab SOL
            from the Solana faucet to finish up.
          </p>
          <a
            className="faucet-claim-tx"
            href={SOLANA_DEVNET_FAUCET_URL}
            target="_blank"
            rel="noreferrer"
          >
            Get devnet SOL from Solana faucet
          </a>
          <button className="session-fund" onClick={onDismissClaim} type="button">
            Continue
          </button>
        </>
      )}

      {view === "claimed" && (
        <p className="faucet-claim-copy success" role="status">
          You&apos;re in — this wallet already claimed its starter funds. The
          on-chain receipt keeps it to one claim per wallet.
        </p>
      )}

      {view === "full" && (
        <p className="faucet-claim-copy" role="status">
          The first {claimCap} claims are gone — the tap has run dry for new
          wallets.
        </p>
      )}

      {view === "error" && (
        <>
          <p className="faucet-claim-copy error" role="alert">
            {error ?? "The claim failed — try again."}
          </p>
          <button className="session-fund" onClick={onClaim} type="button">
            Try the claim again
          </button>
          <button className="faucet-claim-dismiss" onClick={onDismissClaim} type="button">
            Dismiss
          </button>
        </>
      )}
    </div>
  );
}
