"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CommandDeck } from "@/app/components/command-deck";
import { BrandMark } from "@/app/components/brand-mark";
import { DoubleCup } from "@/app/components/double-cup";
import { SoundToggle } from "@/app/components/sound-toggle";
import { play as playCue } from "@/app/lib/sound";
import { FaucetClaim } from "@/app/components/faucet-claim";
import { FaucetToast } from "@/app/components/faucet-toast";
import { PriceArena } from "@/app/components/price-arena";
import { YourPlays } from "@/app/components/your-plays";
import { SessionGate } from "@/app/components/session-gate";
import { SessionIndicator } from "@/app/components/session-indicator";
import { RouteNav } from "@/app/components/route-nav";
import { useGameSnapshot } from "@/app/hooks/use-game-snapshot";
import { useGameWallet } from "@/app/hooks/use-game-wallet";
import { useGameSession } from "@/app/hooks/use-game-session";
import { usePlayTransaction } from "@/app/hooks/use-play-transaction";
import { useDevnetFaucet } from "@/app/hooks/use-devnet-faucet";
import { usePersistentPositions } from "@/app/hooks/use-persistent-positions";
import { usePythMarket } from "@/app/hooks/use-pyth-market";
import { ImperialOrderPanel } from "@/app/components/imperial-order-panel";
import { MarketSwitcher } from "@/app/components/market-switcher";
import { PrivateBalancePanel } from "@/app/components/private-balance-panel";
import { PythPriceChart } from "@/app/components/pyth-price-chart";
import type { Direction } from "@/app/lib/domain";
import { DEFAULT_PYTH_SYMBOL, isLeverGameSymbol } from "@/app/lib/pyth/symbols";

/** How recently a play must have expired for its result to make a sound. */
const SOUND_WINDOW_MS = 30_000;

function compactAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

export function GameArena() {
  const wallet = useGameWallet();
  const {
    snapshot,
    error,
    oracleError,
    marketError,
    positionError,
    refreshing,
    refresh,
    setWalletBalanceUsd,
  } = useGameSnapshot(wallet.address);
  const session = useGameSession();
  const transaction = usePlayTransaction(snapshot, refresh, session.session, session.refresh);
  const faucet = useDevnetFaucet(wallet.address, refresh, setWalletBalanceUsd);
  const walletAddress = wallet.address;
  const connectWallet = wallet.connect;
  const [clock, setClock] = useState<number | null>(null);
  const [sessionPrompted, setSessionPrompted] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState(DEFAULT_PYTH_SYMBOL);
  const pyth = usePythMarket(selectedSymbol);
  const leverGameActive = isLeverGameSymbol(selectedSymbol);

  useEffect(() => {
    const tick = () => setClock(Date.now());
    const timeout = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 100);
    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("session") !== "setup") return;
    window.history.replaceState(null, "", window.location.pathname);
    const timeout = window.setTimeout(() => {
      setSessionPrompted(true);
      if (!walletAddress) void connectWallet();
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [connectWallet, walletAddress]);

  const now = clock ?? snapshot?.capturedAt ?? 0;
  const displayPrice = leverGameActive
    ? snapshot?.currentPrice ?? null
    : pyth.price?.price ?? null;
  const displayLabel = leverGameActive
    ? snapshot?.marketLabel
    : pyth.listing?.pyth.label ?? selectedSymbol;

  const persistent = usePersistentPositions(
    wallet.address,
    snapshot?.marketId ?? null,
    snapshot?.plays ?? [],
    snapshot?.currentPrice ?? 0,
    now,
  );
  const plays = useMemo(
    () => {
      if (
        !transaction.pendingPlay ||
        persistent.plays.some((play) => play.id === transaction.pendingPlay?.id)
      ) {
        return persistent.plays;
      }
      return [transaction.pendingPlay, ...persistent.plays];
    },
    [persistent.plays, transaction.pendingPlay],
  );
  /**
   * Sound FX. A kaching for every round won; the bandos fanfare when a win
   * makes three in a row. Settlement is what triggers them — a play that
   * expires and is still settling, or is refunded, makes no sound, because a
   * refund is not a win.
   *
   * Only plays that expired in the last half minute can sound. History
   * arrives asynchronously (snapshot, indexer, websocket), so "whatever was
   * settled at first render" is the wrong baseline: it is usually empty, and
   * every past win would then ring the till as the history loaded. A recent
   * expiry is a property of the play itself, so it holds however late the
   * history turns up.
   */
  const heard = useRef<Set<string>>(new Set());
  const streak = useRef(0);
  useEffect(() => {
    const now = Date.now();
    const fresh = plays
      .filter((p) => (p.status === "won" || p.status === "lost") && !heard.current.has(p.id))
      .sort((a, b) => a.expiresAt - b.expiresAt);
    for (const p of fresh) {
      heard.current.add(p.id);
      // Settlement lands within ~10s of expiry; anything older is history.
      if (now - p.expiresAt > SOUND_WINDOW_MS) continue;
      if (p.status === "won") {
        streak.current += 1;
        playCue(streak.current % 3 === 0 ? "bandos" : "kaching");
      } else {
        streak.current = 0;
      }
    }
  }, [plays]);

  const occupiedPositions =
    (snapshot?.plays.length ?? 0) +
    (transaction.pendingPlay &&
    !snapshot?.plays.some((play) => play.id === transaction.pendingPlay?.id)
      ? 1
      : 0);

  const requestSession = () => {
    if (session.ready || session.busy) return;
    setSessionPrompted(true);
    if (!wallet.address) {
      void wallet.connect();
    }
  };

  const placePlay = (direction: Direction, amount: number) => {
    if (!session.ready) {
      requestSession();
      return;
    }
    setSessionPrompted(false);
    void transaction.submit(direction, amount);
  };

  const requestTestFunds = () => {
    if (!wallet.address) {
      void wallet.connect();
      return;
    }
    void faucet.fund();
  };

  if (!snapshot) {
    return (
      <main className="loading-screen">
        <div className="loading-cup"><DoubleCup label="LEVER" sub="10 SEC · 1000× · DEVNET" maxWidth={180} /></div>
        <strong>{error ? "Live market unavailable" : "Loading market"}</strong>
        <p>{error ?? "Connecting to the live price feed…"}</p>
        {error ? <button onClick={() => void refresh()} type="button">Try again</button> : null}
      </main>
    );
  }

  const walletLabel = wallet.address
    ? compactAddress(wallet.address)
    : wallet.available
      ? wallet.connecting ? "Connecting…" : "Connect wallet"
      : "Wallet not found";

  const windowOpen = snapshot.priceHistory[0]?.price;
  const change = windowOpen !== undefined ? snapshot.currentPrice - windowOpen : null;
  const changePct = windowOpen ? Math.abs(((snapshot.currentPrice - windowOpen) / windowOpen) * 100) : 0;

  return (
    <main className="app-shell" data-mode={snapshot.mode}>
      <header className="topbar">
        <div className="brand-area">
          <BrandMark />
          <RouteNav active="trade" />
        </div>
        <div className="topbar-actions">
          <button className="quiet-button help-toggle" onClick={() => setShowHelp(true)} type="button">
            How to play
          </button>
          {faucet.available ? (
            <button
              className="quiet-button"
              disabled={faucet.busy}
              onClick={requestTestFunds}
              type="button"
              title={faucet.targetSol !== null && faucet.targetUsdc !== null ? `Top up to ${faucet.targetSol} devnet SOL and $${faucet.targetUsdc} test USDC` : "Get devnet test funds"}
            >
              {faucet.busy ? "Funding…" : "Get test funds"}
            </button>
          ) : null}
          <SessionIndicator
            active={session.ready}
            checking={session.busy && !session.ready}
            onRequestSetup={requestSession}
          />
          {wallet.address && session.ready ? (
            <div className="stat-block" title="One-hour session spending allowance remaining">
              <span>Session limit</span>
              <strong className="num">${session.remainingAllowanceUsd?.toFixed(2)}</strong>
            </div>
          ) : null}
          <SoundToggle />
          <div
            className="stat-block"
            title={snapshot.walletBalanceUsd === null
              ? "Available after you deposit test USDC into the arena"
              : "Test USDC available on the MagicBlock arena"}
          >
            <span>Buying power</span>
            <strong className="num">{snapshot.walletBalanceUsd === null ? "—" : `$${snapshot.walletBalanceUsd.toFixed(2)}`}</strong>
          </div>
          <button className="wallet" onClick={() => void wallet.connect()} disabled={wallet.connecting} type="button">
            <span className={`dot ${wallet.address ? "is-connected" : ""}`} />
            <span className="wallet-label">{walletLabel}</span>
          </button>
        </div>
      </header>

      {error ? <div className="system-banner error" role="alert"><strong>Live updates paused</strong><span>{error}</span><button onClick={() => void refresh()} type="button">Retry</button></div> : null}
      {oracleError ? <div className="system-banner warning" role="status"><strong>Price stream degraded</strong><span>{oracleError} · snapshot fallback remains active</span></div> : null}
      {marketError ? <div className="system-banner warning" role="status"><strong>Arena updates degraded</strong><span>{marketError} · snapshot fallback remains active</span></div> : null}
      {positionError ? <div className="system-banner warning" role="status"><strong>Position updates degraded</strong><span>{positionError} · snapshot fallback remains active</span></div> : null}
      {snapshot.marketMode === "close-only" ? <div className="system-banner warning" role="status"><strong>Trading paused</strong><span>This market is settling existing positions.</span></div> : null}
      <FaucetToast
        message={faucet.message}
        tone={faucet.tone}
        actionUrl={faucet.actionUrl}
      />

      <div className="col">
        <div className="stage">
          <section className="quote">
            <div className="quote-top">
              <span className="eyebrow">{displayLabel}</span>
              <span className={`feed-pill ${leverGameActive ? snapshot.feedHealth : pyth.price ? "live" : "offline"}`}>
                <i aria-hidden="true" />
                {leverGameActive
                  ? snapshot.feedHealth === "live"
                    ? `Live · ${snapshot.feedAgeSeconds.toFixed(1)}s`
                    : snapshot.feedHealth === "delayed"
                      ? `Delayed · last update ${snapshot.feedAgeSeconds.toFixed(0)}s ago`
                      : "Offline"
                  : pyth.price
                    ? "Live · Pyth Pro"
                    : "Waiting for Pyth"}
              </span>
            </div>
            <MarketSwitcher
              symbol={selectedSymbol}
              listings={pyth.listings}
              onChange={setSelectedSymbol}
            />
            <h1 className="num">{displayPrice === null ? "—" : `$${displayPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: displayPrice >= 100 ? 2 : 6 })}`}</h1>
            {leverGameActive && change !== null ? (
              <span className={`chg num ${change >= 0 ? "positive" : "negative"}`}>
                {change >= 0 ? "▲" : "▼"} ${Math.abs(change).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({changePct.toFixed(3)}%) · last 40s
              </span>
            ) : leverGameActive ? (
              <span className="chg">10-second plays · 1000× sensitivity</span>
            ) : (
              <span className="chg">Pyth Pro chart · 10-second Lever plays stay on Bitcoin</span>
            )}
            {pyth.error ? <p className="chg">{pyth.error}</p> : null}
          </section>
          {leverGameActive ? (
            <PriceArena
              snapshot={snapshot}
              plays={plays}
              now={now}
              celebratingIds={persistent.celebratingIds}
            />
          ) : (
            <PythPriceChart
              bars={pyth.bars}
              lastPrice={pyth.price?.price ?? null}
              label={displayLabel ?? selectedSymbol}
            />
          )}
        </div>

        <aside className="rail">
          {leverGameActive ? (
            <>
              <CommandDeck
                snapshot={snapshot}
                occupiedPositions={occupiedPositions}
                busy={transaction.busy}
                sessionReady={session.ready}
                submissionReady={transaction.submissionReady}
                sessionAllowanceUsd={session.remainingAllowanceUsd}
                statusMessage={transaction.statusMessage}
                needsRecovery={transaction.needsRecovery}
                onRecover={() => void transaction.recover()}
                onPlay={placePlay}
              />
              <YourPlays
                plays={plays}
                now={now}
                celebratingIds={persistent.celebratingIds}
                fallbackClaimableUsd={snapshot.fallbackClaimableUsd}
                claimBusy={transaction.claimBusy}
                onClaimFallback={() => void transaction.claimFallback()}
              />
            </>
          ) : (
            <section className="aux-panel">
              <span className="eyebrow">Lever arena</span>
              <p>Ten-second Up/Down plays stay on the Bitcoin market. Switch back to Bitcoin to play.</p>
            </section>
          )}
          <ImperialOrderPanel
            listing={pyth.listing}
            tradingEnabled={pyth.tradingEnabled}
            walletAddress={wallet.address}
          />
          <PrivateBalancePanel walletAddress={wallet.address} />
        </aside>
      </div>

      <div className="mode-badge"><span className={refreshing ? "pulse" : ""} />{snapshot.notice}</div>

      <SessionGate
        key={session.session?.sessionToken ?? "new-session"}
        visible={sessionPrompted && Boolean(wallet.address) && !session.ready}
        busy={session.busy}
        defaultAllowanceUsd={session.defaultAllowanceUsd}
        walletBalanceUsd={snapshot.walletBalanceUsd}
        progress={session.progress}
        hasStoredSession={session.hasStoredSession}
        error={session.error}
        faucetAvailable={faucet.available}
        faucetBusy={faucet.busy}
        faucetClaim={faucet.available ? (
          <FaucetClaim
            walletAddress={wallet.address}
            targetSol={faucet.targetSol}
            targetUsdc={faucet.targetUsdc}
            claimCap={faucet.claimCap}
            claimsRemaining={faucet.claimsRemaining}
            alreadyClaimed={faucet.alreadyClaimed}
            phase={faucet.claimPhase}
            lastResult={faucet.lastResult}
            error={faucet.claimError}
            onClaim={() => void faucet.fund()}
            onConnect={() => void wallet.connect()}
            onDismissClaim={faucet.dismissClaim}
          />
        ) : undefined}
        onStart={(amount) => {
          void session.start(amount).then(async (ready) => {
            if (ready) {
              await refresh();
              setSessionPrompted(false);
            }
          });
        }}
        onFund={requestTestFunds}
        onDismiss={() => setSessionPrompted(false)}
      />

      {showHelp ? (
        <div className="dialog-backdrop" role="presentation" onMouseDown={() => setShowHelp(false)}>
          <section className="help-dialog" role="dialog" aria-modal="true" aria-labelledby="help-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="dialog-close" onClick={() => setShowHelp(false)} type="button" aria-label="Close help">×</button>
            <span className="eyebrow">Three simple steps</span>
            <h2 id="help-title">How to play</h2>
            <ol>
              <li><strong>Pick an amount.</strong><span>You can lose at most that amount.</span></li>
              <li><strong>Play up or down.</strong><span>Choose where the price will finish after 10 seconds.</span></li>
              <li><strong>Watch your positions.</strong><span>At 0.0s the result may still be settling for up to 10 seconds.</span></li>
            </ol>
            <p>Profit follows the favorable price move ×1000, capped at 5× your stake before the 10% profit fee. A refund is not a win.</p>
            <button className="dialog-action" onClick={() => setShowHelp(false)} type="button">Got it</button>
          </section>
        </div>
      ) : null}
    </main>
  );
}
