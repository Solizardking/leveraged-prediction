"use client";
import Link from "next/link";
import { fmtSol, pct } from "@/app/lib/launchpad/format";

export interface LaunchItem {
  mint: string;
  name: string;
  ticker: string;
  image: string;
  creator: string;
  createdAt: number;
  legacy?: boolean;
  verified?: boolean;
  snapshot?: { rs: string; complete: boolean; status: string; priceSol: number };
}

const GRAD_LAMPORTS = 85_000_000_000;

export function LaunchCard({ item }: { item: LaunchItem }) {
  const rs = item.snapshot ? BigInt(item.snapshot.rs) : 0n;
  const progress = Math.min(1, Number(rs) / GRAD_LAMPORTS);
  return (
    <Link href={`/launchpad/coin/${item.mint}`} className="lp-card lp-launch-card">
      <div className="lp-launch-head">
        {item.image ? <img src={item.image} alt="" className="lp-launch-img" /> : <div className="lp-launch-img lp-placeholder" />}
        <div>
          <strong>{item.name || "Unnamed"}</strong>
          <span className="lp-muted"> ${item.ticker || "?"}</span>
          <div className="lp-muted lp-small">{item.mint.slice(0, 6)}…{item.mint.slice(-6)}{item.legacy ? <> · <span className="lp-warn">legacy curve</span></> : null}</div>
        </div>
      </div>
      <div className="lp-progress"><div className="lp-progress-fill" style={{ width: `${progress * 100}%` }} /></div>
      <div className="lp-launch-meta">
        <span>{fmtSol(rs)} raised</span>
        <span>{item.snapshot?.complete ? "Graduated" : `${pct(progress)} to graduation`}</span>
      </div>
    </Link>
  );
}
