"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fmtSol, fmtTime, fmtTokens } from "@/app/lib/launchpad/format";

/**
 * Token replay — ported from the lean-launches app. Plays the coin's life
 * back from its reconstructed trade tape: price line drawing forward,
 * tape rows lighting up as their moment passes. Play/pause, scrub, speed.
 * Data = /api/launchpad/coins/:mint/replay (chain-reconstructed by
 * replaying the curve program's own quote math; see program/history).
 */

export interface ReplayStep {
  signature: string;
  slot: number;
  time: number;
  side: "buy" | "sell";
  trader: string;
  solAmount: string;
  tokenAmount: string;
  priceAfter: number;
  execPrice: number;
}

const SPEEDS = [1, 4, 16, 60];

function ReplayChart({
  points,
  cursorPrice,
  height = 260,
}: {
  points: Array<{ time: number; price: number }>;
  cursorPrice: number | null;
  height?: number;
}) {
  const W = 720;
  const geom = useMemo(() => {
    if (points.length < 1) return null;
    const prices = points.map((p) => p.price);
    let max = Math.max(...prices);
    let min = Math.min(...prices);
    if (max === min) {
      max *= 1.01;
      min *= 0.99;
    }
    const t0 = points[0].time;
    const t1 = points[points.length - 1].time || t0 + 1;
    const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * W;
    const y = (v: number) => height - ((v - min) / (max - min)) * height;
    return { x, y };
  }, [points, height]);
  if (!geom) return <div className="lp-chart-empty">No trades to replay yet.</div>;
  const d = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${geom.x(p.time).toFixed(1)},${geom.y(p.price).toFixed(1)}`)
    .join(" ");
  const last = points[points.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="lp-chart" role="img" aria-label="replay price chart">
      <defs>
        <linearGradient id="lpReplayStroke" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#9945FF" />
          <stop offset="100%" stopColor="#14F195" />
        </linearGradient>
      </defs>
      <path d={d} fill="none" stroke="url(#lpReplayStroke)" strokeWidth="2" />
      {last ? <circle cx={geom.x(last.time)} cy={geom.y(last.price)} r="4" fill="#14F195" /> : null}
      {cursorPrice !== null ? (
        <text x="8" y="18" fill="var(--ink)" fontSize="13">
          {cursorPrice.toExponential(3)} SOL
        </text>
      ) : null}
    </svg>
  );
}

export function Replay({ mint, genesisPrice }: { mint: string; genesisPrice: number }) {
  const [steps, setSteps] = useState<ReplayStep[] | null>(null);
  const [complete, setComplete] = useState(true);
  const [cursor, setCursor] = useState(0); // steps revealed
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/launchpad/coins/${mint}/replay`)
      .then((r) => r.json())
      .then((j) => {
        if (!live) return;
        setSteps(j.steps ?? []);
        setComplete(j.complete !== false);
        setCursor(0);
      })
      .catch(() => {
        if (live) setSteps([]);
      });
    return () => {
      live = false;
    };
  }, [mint]);

  useEffect(() => {
    if (!playing || !steps) return;
    timer.current = setInterval(() => {
      setCursor((c) => {
        if (c >= steps.length) {
          setPlaying(false);
          return c;
        }
        return c + 1;
      });
    }, 1000 / speed);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [playing, speed, steps]);

  const points = useMemo(() => {
    if (!steps) return [];
    const revealed = steps.slice(0, cursor);
    const pts = [{ time: steps[0]?.time ?? 0, price: genesisPrice }];
    for (const s of revealed) pts.push({ time: s.time, price: s.priceAfter });
    return pts;
  }, [steps, cursor, genesisPrice]);

  if (steps === null) return <p className="lp-muted">Loading replay…</p>;
  if (!steps.length) return <p className="lp-muted">No trades yet — nothing to replay.</p>;

  const current = cursor > 0 ? steps[cursor - 1] : null;

  return (
    <div className="lp-replay">
      <ReplayChart points={points} cursorPrice={current ? current.priceAfter : genesisPrice} />
      {!complete ? (
        <p className="lp-warn lp-small">
          Partial tape: public RPC returned only part of this coin&apos;s history, so the replay
          covers the trades that could be reconstructed.
        </p>
      ) : null}
      <div className="lp-replay-controls">
        <button
          type="button"
          className="lp-chip-btn"
          onClick={() => {
            if (cursor >= steps.length) setCursor(0);
            setPlaying((p) => !p);
          }}
        >
          {playing ? "Pause" : cursor >= steps.length ? "Replay again" : "Play"}
        </button>
        {SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            className={`lp-chip-btn ${speed === s ? "lp-on" : ""}`}
            onClick={() => setSpeed(s)}
          >
            {s}×
          </button>
        ))}
        <input
          type="range"
          min={0}
          max={steps.length}
          value={cursor}
          onChange={(e) => {
            setPlaying(false);
            setCursor(Number(e.target.value));
          }}
          aria-label="Scrub replay"
        />
        <span className="lp-muted lp-small">
          {cursor} / {steps.length} trades
          {current ? ` · ${fmtTime(current.time)}` : ""}
        </span>
      </div>
      <div className="lp-tape">
        {steps.map((s, i) => (
          <div key={s.signature + i} className={`lp-tape-row ${i < cursor ? "lp-lit" : ""}`}>
            <span className={s.side === "buy" ? "lp-buy" : "lp-sell"}>{s.side.toUpperCase()}</span>
            <span>{fmtTokens(BigInt(s.tokenAmount))} tokens</span>
            <span>{fmtSol(BigInt(s.solAmount))}</span>
            <span className="lp-muted">{fmtTime(s.time)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
