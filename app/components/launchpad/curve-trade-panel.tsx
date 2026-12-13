"use client";

import { useEffect, useMemo, useState } from "react";
import { Keypair, PublicKey } from "@solana/web3.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import type { CurveState } from "@/app/lib/launchpad/program/curve-layout";
import { quoteBuy, quoteSell } from "@/app/lib/launchpad/program/quote";
import {
  buildBuyIxs,
  buildInitPositionIxs,
  buildSellIx,
} from "@/app/lib/launchpad/program/instructions";
import { findPosition } from "@/app/lib/launchpad/program/rpc";
import { buildAndSend } from "@/app/lib/launchpad/client/send-tx";
import { fmtSol, fmtTokens } from "@/app/lib/launchpad/format";
import { useLaunchpadUi } from "@/app/components/launchpad/ui";

const SOL_QUICK = [0.1, 0.5, 1, 5];
const SELL_PCTS = [10, 25, 50, 100];

/**
 * Curve buy/sell panel — the trading logic of the lean-launches TradeForm
 * (quote math from the program's own quotes, position auto-create on first
 * buy, min-out slippage guard, simulate-then-sign pipeline) rendered on
 * Lever's own trade-ticket skeleton from CommandDeck: `.ticket` section,
 * `.stake-row` + `.amount` + `.presets`, the `.economics` quote line, a
 * `.play-button` action, and `.write-lock` status messaging.
 *
 * Positions are program accounts (not SPL balances) until settlement, so
 * a first buy creates the position account in the same flow. Every
 * transaction is built unsigned and signed by the user's browser wallet.
 */
export function CurveTradePanel({
  curve,
  onTraded,
}: {
  curve: CurveState;
  onTraded?: () => void;
}) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const { toast } = useLaunchpadUi();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState(1); // percent
  const [busy, setBusy] = useState(false);
  const [position, setPosition] = useState<{ address: PublicKey; balance: bigint } | null>(null);
  const [solBal, setSolBal] = useState<number | null>(null);

  const user = wallet.publicKey;
  useEffect(() => {
    let live = true;
    if (!user) {
      setPosition(null);
      setSolBal(null);
      return;
    }
    (async () => {
      const [pos, bal] = await Promise.all([
        findPosition(curve.address, user, curve.mint).catch(() => null),
        connection.getBalance(user).catch(() => null),
      ]);
      if (!live) return;
      setPosition(pos ? { address: pos.address, balance: pos.balance } : null);
      setSolBal(bal !== null ? bal / 1e9 : null);
    })();
    return () => {
      live = false;
    };
  }, [user, curve.address, curve.mint, connection, busy]);

  const parsed = useMemo(() => {
    const n = parseFloat(amount);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [amount]);

  type Quote =
    | { kind: "buy"; solIn: bigint; out: bigint; minOut: bigint }
    | { kind: "sell"; tokIn: bigint; out: bigint; minOut: bigint };
  const quote = useMemo<Quote | null>(() => {
    if (!parsed) return null;
    if (side === "buy") {
      const solIn = BigInt(Math.round(parsed * 1e9));
      const out = quoteBuy(curve.vs, curve.vt, curve.rt, solIn);
      const minOut = (out * BigInt(Math.round((100 - slippage) * 100))) / 10_000n;
      return { kind: "buy", solIn, out, minOut };
    }
    const tokIn = BigInt(Math.round(parsed * 1e6));
    const out = quoteSell(curve.vs, curve.vt, tokIn);
    const minOut = (out * BigInt(Math.round((100 - slippage) * 100))) / 10_000n;
    return { kind: "sell", tokIn, out, minOut };
  }, [parsed, side, slippage, curve]);

  const graduated = curve.complete || curve.status !== "active";

  async function trade() {
    if (!user || !quote) return;
    setBusy(true);
    try {
      let positionKey = position?.address;
      if (quote.kind === "buy") {
        if (!positionKey) {
          const pos = Keypair.generate();
          const rent = await connection.getMinimumBalanceForRentExemption(72);
          const sig = await buildAndSend({
            connection,
            wallet,
            ixs: buildInitPositionIxs({ user, curve: curve.address, position: pos, rentLamports: rent }),
            extraSigners: [pos],
          });
          positionKey = pos.publicKey;
          toast("Position created", { body: sig.slice(0, 12) + "…", kind: "ok" });
        }
        const sig = await buildAndSend({
          connection,
          wallet,
          ixs: buildBuyIxs({
            user,
            curve: curve.address,
            position: positionKey,
            solIn: quote.solIn,
            minTokens: quote.minOut,
          }),
        });
        toast("Buy confirmed", { body: sig, kind: "ok" });
      } else {
        if (!positionKey) throw new Error("no position to sell from");
        const sig = await buildAndSend({
          connection,
          wallet,
          ixs: [
            buildSellIx({
              user,
              curve: curve.address,
              position: positionKey,
              tokIn: quote.tokIn,
              minSol: quote.minOut,
            }),
          ],
        });
        toast("Sell confirmed", { body: sig, kind: "ok" });
      }
      setAmount("");
      onTraded?.();
    } catch (e) {
      toast("Trade failed", { body: e instanceof Error ? e.message : String(e), kind: "err" });
    } finally {
      setBusy(false);
    }
  }

  const statusMessage = !user
    ? "Connect your wallet to trade this curve"
    : graduated
      ? "Bonding complete — trading has moved to the Raydium pool"
      : busy
        ? "Finishing the previous trade…"
        : null;

  return (
    <section className="ticket" aria-label="Curve buy and sell controls">
      <div className="lp-side-toggle" role="tablist" aria-label="Trade side">
        <button
          type="button"
          role="tab"
          aria-selected={side === "buy"}
          className={side === "buy" ? "is-buy" : ""}
          onClick={() => setSide("buy")}
        >
          Buy
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={side === "sell"}
          className={side === "sell" ? "is-sell" : ""}
          onClick={() => setSide("sell")}
        >
          Sell
        </button>
      </div>

      <div className="field">
        <label htmlFor="lp-amount">{side === "buy" ? "Buy amount" : "Sell amount"}</label>
        <div className="stake-row">
          <div className="amount">
            <span aria-hidden="true">{side === "buy" ? "SOL" : "TKN"}</span>
            <input
              id="lp-amount"
              type="text"
              inputMode="decimal"
              placeholder="0.0"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </div>
          <div className="presets" aria-label="Amount presets">
            {side === "buy"
              ? SOL_QUICK.map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`num ${parsed === v ? "is-selected" : ""}`}
                    onClick={() => setAmount(String(v))}
                  >
                    {v}
                  </button>
                ))
              : SELL_PCTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className="num"
                    onClick={() => {
                      if (position) setAmount(String((Number(position.balance) / 1e6) * (p / 100)));
                    }}
                  >
                    {p}%
                  </button>
                ))}
          </div>
        </div>
      </div>

      <div className="lp-slippage">
        <label htmlFor="lp-slippage">Slippage %</label>
        <input
          id="lp-slippage"
          type="text"
          inputMode="decimal"
          value={slippage}
          onChange={(event) => setSlippage(parseFloat(event.target.value) || 0)}
        />
        <span className="lp-muted lp-small">
          {side === "buy"
            ? solBal !== null
              ? `balance ${solBal.toFixed(3)} SOL`
              : ""
            : `position ${position ? fmtTokens(position.balance) : "0"} tokens`}
        </span>
      </div>

      <p className="economics num" aria-live="polite">
        {quote ? (
          quote.kind === "buy" ? (
            <>
              ≈ <b>{fmtTokens(quote.out)} tokens</b> · min {fmtTokens(quote.minOut)}
            </>
          ) : (
            <>
              ≈ <b>{fmtSol(quote.out)}</b> · min {fmtSol(quote.minOut)}
            </>
          )
        ) : (
          <b>Enter an amount to see the curve quote</b>
        )}
      </p>

      <div className="direction-actions lp-single-action">
        <button
          className={`play-button ${side === "buy" ? "play-up" : "play-down"}`}
          disabled={!user || !quote || busy || graduated}
          onClick={() => void trade()}
          type="button"
        >
          {!user ? "Connect wallet" : busy ? "Sending…" : side === "buy" ? "Buy" : "Sell"}
        </button>
      </div>

      {curve.legacy ? (
        <p className="write-lock">
          Legacy pre-upgrade curve (408 B layout). Buys/sells are built identically and simulated
          before signing — if the current program rejects a legacy account, simulation stops the
          trade before anything is signed. Positions created pre-upgrade store the mint (not the
          curve) in their first field; your balance is looked up either way, but the current
          program may not accept a sell against a pre-upgrade position.
        </p>
      ) : null}
      {statusMessage ? (
        <div className="write-lock" role="status">
          <span>{statusMessage}</span>
        </div>
      ) : null}
    </section>
  );
}
