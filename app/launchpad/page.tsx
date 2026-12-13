"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { LaunchCard, type LaunchItem } from "@/app/components/launchpad/launch-card";
import { fmtSol } from "@/app/lib/launchpad/format";

type Tab = "new" | "raised" | "graduated";

interface IndexerInfo {
  lastRunAt: number | null;
  lastCount: number;
  lastError: string | null;
  intervalMs: number;
  fromSlot?: number;
}

/**
 * Launchpad home — the launches feed IS the page. Tabs mirror pump's
 * surfacing: New / Raised (about to graduate) / Graduated. New launches
 * appear the moment their create confirms (register-on-confirm,
 * chain-verified server-side); the Curve listener/indexer reconciles
 * behind it and covers every curve since the program's deploy slot,
 * legacy 408 B layouts included. Indexer health is one small status
 * line under the feed header — never a panel, never the content.
 */
export default function LaunchpadHomePage() {
  const [items, setItems] = useState<LaunchItem[] | null>(null);
  const [global, setGlobal] = useState<Record<string, string> | null>(null);
  const [indexer, setIndexer] = useState<IndexerInfo | null>(null);
  const [tab, setTab] = useState<Tab>("new");

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const r = await fetch("/api/launchpad/launches");
        const j = await r.json();
        if (!live) return;
        setItems(j.items ?? []);
        setGlobal(j.global ?? null);
        setIndexer(j.indexer ?? null);
      } catch {
        if (live) setItems([]);
      }
    };
    load();
    const iv = setInterval(load, 15_000);
    return () => {
      live = false;
      clearInterval(iv);
    };
  }, []);

  const shown = useMemo(() => {
    if (!items) return null;
    if (tab === "raised") {
      return items
        .filter((it) => !it.snapshot?.complete)
        .sort((a, b) => {
          const ra = a.snapshot ? Number(BigInt(a.snapshot.rs)) : 0;
          const rb = b.snapshot ? Number(BigInt(b.snapshot.rs)) : 0;
          return rb - ra;
        });
    }
    if (tab === "graduated") return items.filter((it) => it.snapshot?.complete);
    return items; // API returns newest first
  }, [items, tab]);

  const indexerNote = (() => {
    if (!indexer) return null;
    if (indexer.lastError)
      return `Indexer hiccup (${indexer.lastError.slice(0, 60)}) — showing the last verified index; new launches still list instantly on confirm.`;
    if (indexer.lastRunAt) {
      const age = Math.max(0, Math.floor(Date.now() / 1000) - indexer.lastRunAt);
      return age > 60
        ? `Indexer last scanned ${Math.floor(age / 60)}m ago — feed may lag chain state; new launches still list instantly on confirm.`
        : `Indexer live · scanned ${indexer.lastCount} curve${indexer.lastCount === 1 ? "" : "s"} just now · covers every curve since deploy slot ${indexer.fromSlot ?? 479496929}, legacy layouts included.`;
    }
    return "Indexer warming up — new launches list instantly on confirm.";
  })();

  return (
    <div className="lp-feed">
      <section className="lp-hero">
        <span className="eyebrow">Lean Curve launchpad</span>
        <h1>
          Launch on the <span className="lp-grad">Lean curve</span>
        </h1>
        <p className="lp-muted">
          Pump-style fair launches on our own Solana bonding-curve program, inside Lever. Bonding
          completes at
          {global ? ` ${fmtSol(BigInt(global.graduationThreshold))}` : " 85 SOL"}, then the pool
          migrates to Raydium. Every mint ends in <strong>LEAN</strong> or <strong>PQ</strong>.
        </p>
        <Link href="/launchpad/launch" className="lp-btn lp-btn-primary">
          Launch a token
        </Link>
      </section>

      <section>
        <div className="lp-feed-head">
          <div className="lp-tabs" role="tablist" aria-label="Launch feed">
            <button className={tab === "new" ? "lp-on" : ""} onClick={() => setTab("new")} type="button">
              New
            </button>
            <button className={tab === "raised" ? "lp-on" : ""} onClick={() => setTab("raised")} type="button">
              Raised
            </button>
            <button className={tab === "graduated" ? "lp-on" : ""} onClick={() => setTab("graduated")} type="button">
              Graduated
            </button>
          </div>
          {indexerNote ? <span className="lp-muted lp-small">{indexerNote}</span> : null}
        </div>
        {shown === null ? (
          <p className="lp-muted">Loading the feed…</p>
        ) : shown.length === 0 ? (
          <div className="lp-card lp-empty-feed">
            {tab === "graduated" ? (
              <>
                <p>No graduations yet — no launch has reached 85 SOL raised.</p>
                <p className="lp-muted">Graduated tokens trade on their Raydium CPMM pool.</p>
              </>
            ) : (
              <>
                <p>No native launches in the index yet.</p>
                <p className="lp-muted">
                  Be the first: name, ticker, image — launched in under a minute.
                </p>
                <Link href="/launchpad/launch" className="lp-btn lp-btn-primary">
                  Launch the first token
                </Link>
              </>
            )}
          </div>
        ) : (
          <div className="lp-launch-grid">
            {shown.map((it) => (
              <LaunchCard key={it.mint} item={it} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
