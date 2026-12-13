"use client";
import { fmtSol, pct } from "@/app/lib/launchpad/format";

export function BondingProgress({ rs, grad, complete }: { rs: bigint; grad: bigint; complete: boolean }) {
  const p = grad > 0n ? Math.min(1, Number(rs) / Number(grad)) : 0;
  return (
    <div className="lp-bonding">
      <div className="lp-bonding-head">
        <span>Bonding progress</span>
        <strong>{complete ? "Complete — ready to migrate" : pct(p)}</strong>
      </div>
      <div className="lp-progress lp-big"><div className="lp-progress-fill" style={{ width: `${p * 100}%` }} /></div>
      <div className="lp-bonding-meta">
        <span>{fmtSol(rs)} raised</span>
        <span>graduates at {fmtSol(grad)}</span>
      </div>
    </div>
  );
}
