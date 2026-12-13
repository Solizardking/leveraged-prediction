"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Keypair } from "@solana/web3.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useRouter } from "next/navigation";
import { buildCreateCurveIxs, freshLaunchKeys } from "@/app/lib/launchpad/program/instructions";
import { CURVE_LEN, MINT_LEN, TOKEN_ACCOUNT_LEN, DEFAULT_MINT_SUFFIX, type MintSuffix } from "@/app/lib/launchpad/program/constants";
import { grindMint } from "@/app/lib/launchpad/client/grind-client";
import { describeExpectedTries } from "@/app/lib/launchpad/grind";
import { buildAndSend } from "@/app/lib/launchpad/client/send-tx";
import { useLaunchpadUi } from "@/app/components/launchpad/ui";
import {
  EMPTY_LAUNCH_FORM, hasAdvancedContent, launchCost, launchFormErrors, launchFormReady,
  type LaunchCostBreakdown,
} from "@/app/lib/launchpad/launch-form";
import { fmtSol, shortKey } from "@/app/lib/launchpad/format";

/**
 * Launch form, pass 2 — ONE screen, minimum decisions:
 *
 *  - Pump-parity create: name, ticker, image (drag/drop or pick) and
 *    description up front; socials + image-by-URL sit in a collapsed
 *    fold. The app assembles and hosts the metadata JSON — there is no
 *    "host it yourself" step anywhere.
 *  - The mint grind starts automatically in the background the moment
 *    name + ticker are valid; it is a status line ("mint ready · ends in
 *    PQ"), never a step. PQ by default; LEAN selectable.
 *  - Review is inline on this same screen (supply, authorities, cost).
 *  - ONE primary button. Wallet connection is only asked for at the sign
 *    step. Every pass-1 safety check still runs: suffix assert in the tx
 *    builder, simulation + CU sizing in the send pipeline, cost shown
 *    before signing, and register-on-confirm chain verification after.
 */
export function LaunchForm() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const modal = useWalletModal();
  const router = useRouter();
  const { toast } = useLaunchpadUi();

  const [form, setForm] = useState(EMPTY_LAUNCH_FORM);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [suffix, setSuffix] = useState<MintSuffix>(DEFAULT_MINT_SUFFIX);
  const [phase, setPhase] = useState<"idle" | "uploading" | "building" | "signing" | "registering">("idle");

  // --- background mint grind -------------------------------------------------
  const [grind, setGrind] = useState<{ status: "idle" | "grinding" | "ready"; tries: number; address: string | null }>(
    { status: "idle", tries: 0, address: null },
  );
  const mintRef = useRef<Keypair | null>(null);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const basicsValid = useMemo(
    () => form.name.trim().length > 0 && form.name.trim().length <= 32 &&
      /^[A-Za-z0-9]{1,10}$/.test(form.symbol.trim()),
    [form.name, form.symbol],
  );

  useEffect(() => {
    if (!basicsValid) {
      mintRef.current = null;
      setGrind({ status: "idle", tries: 0, address: null });
      return;
    }
    // (Re)start the grind whenever the basics become valid or the suffix changes.
    mintRef.current = null;
    setGrind({ status: "grinding", tries: 0, address: null });
    const handle = grindMint(suffix, (tries) =>
      setGrind((g) => (g.status === "grinding" ? { ...g, tries } : g)));
    handle.promise.then((kp) => {
      mintRef.current = kp;
      setGrind({ status: "ready", tries: 0, address: kp.publicKey.toBase58() });
    }).catch(() => { /* cancelled or worker error — a fresh effect run restarts it */ });
    return () => { handle.cancel(); };
  }, [basicsValid, suffix]);

  // --- inline review: live rent figures --------------------------------------
  const [cost, setCost] = useState<LaunchCostBreakdown | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([
      connection.getMinimumBalanceForRentExemption(MINT_LEN),
      connection.getMinimumBalanceForRentExemption(TOKEN_ACCOUNT_LEN),
      connection.getMinimumBalanceForRentExemption(CURVE_LEN),
      connection.getMinimumBalanceForRentExemption(679),
    ]).then(([mint, token, curve, metadata]) => {
      if (live) setCost(launchCost({ rent: { mint, token, curve, metadata } }));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [connection]);

  const errors = launchFormErrors(form, !!file);
  const ready = launchFormReady(form, !!file);
  const busy = phase !== "idle";

  function pickFile(f: File | null) {
    setFile(f);
    setPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return f ? URL.createObjectURL(f) : null;
    });
  }

  async function registerWithRetry(payload: Record<string, unknown>): Promise<boolean> {
    // 409 = curve not visible to the server's RPC yet; the tx is already
    // confirmed, so a short retry loop is the right shape.
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const r = await fetch("/api/launchpad/launches/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (r.ok) return true;
        if (r.status !== 409) return false;
      } catch { /* network blip — retry */ }
      await new Promise((res) => setTimeout(res, 2000));
    }
    return false;
  }

  async function launch() {
    if (!wallet.publicKey) { modal.setVisible(true); return; }
    const mintKeypair = mintRef.current;
    if (!mintKeypair) { toast("Mint is still grinding", { body: "One moment — the suffixed mint is not ready yet.", kind: "err" }); return; }
    try {
      // 1) metadata — assembled + hosted by the app from the form fields
      setPhase("uploading");
      const fd = new FormData();
      for (const [k, v] of Object.entries(form)) fd.set(k, v);
      if (file) fd.set("image", file);
      const up = await fetch("/api/launchpad/upload", { method: "POST", body: fd });
      const upJson = await up.json();
      if (!up.ok) throw new Error(upJson.error ?? "metadata upload failed");

      // 2) build + sign (suffix re-asserted inside the builder)
      setPhase("building");
      const extra = freshLaunchKeys();
      const keys = { mint: mintKeypair, custody: extra.custody, curve: extra.curve };
      if (!cost) throw new Error("cost figures unavailable — check your connection and retry");
      const ixs = buildCreateCurveIxs({
        creator: wallet.publicKey,
        keys,
        rent: { mint: cost.mintRent, token: cost.tokenRent, curve: cost.curveRent, metadata: cost.metadataRent },
        metadata: { name: form.name.trim(), symbol: form.symbol.trim().toUpperCase(), uri: upJson.uri },
      });
      setPhase("signing");
      const sig = await buildAndSend({
        connection, wallet, ixs,
        extraSigners: [keys.mint, keys.custody, keys.curve],
      });

      // 3) register-on-confirm: server verifies the confirmed create
      //    against the chain, then the token is on the home feed at once.
      setPhase("registering");
      const mint = keys.mint.publicKey.toBase58();
      const listed = await registerWithRetry({
        signature: sig,
        mint,
        curve: keys.curve.publicKey.toBase58(),
        creator: wallet.publicKey.toBase58(),
        name: form.name.trim(), ticker: form.symbol.trim().toUpperCase(),
        description: form.description, image: upJson.image, metadataUri: upJson.uri,
        website: form.website, twitter: form.twitter, telegram: form.telegram, discord: form.discord,
        venue: "native",
      });
      toast("Launched", {
        body: listed ? `${sig} — live on the home feed now` : `${sig} — confirmed on-chain; the indexer will list it within seconds`,
        kind: "ok",
      });
      router.push(`/launchpad/coin/${mint}`);
    } catch (e) {
      toast("Launch failed", { body: e instanceof Error ? e.message : String(e), kind: "err" });
    } finally {
      setPhase("idle");
    }
  }

  const buttonLabel = !ready
    ? "Add a name, ticker and image to launch"
    : grind.status !== "ready"
      ? "Preparing your mint…"
      : !wallet.publicKey
        ? "Connect wallet & launch"
        : phase === "uploading" ? "Hosting metadata…"
        : phase === "building" ? "Building transaction…"
        : phase === "signing" ? "Confirm in wallet…"
        : phase === "registering" ? "Listing your token…"
        : `Launch ${form.symbol.trim().toUpperCase() || "token"} — wallet signs`;

  return (
    <div className="lp-card lp-launch-form">
      <div className="lp-grid-2">
        <label className="lp-field"><span>Name</span><input value={form.name} onChange={set("name")} maxLength={32} placeholder="Lean Cat" /></label>
        <label className="lp-field"><span>Ticker</span><input value={form.symbol} onChange={set("symbol")} maxLength={10} placeholder="LCAT" /></label>
      </div>

      <div
        className={`lp-dropzone ${dragOver ? "lp-over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); pickFile(e.dataTransfer.files?.[0] ?? null); }}
      >
        {preview ? <img src={preview} alt="" className="lp-launch-img" /> : form.imageUrl.trim() ? <img src={form.imageUrl.trim()} alt="" className="lp-launch-img" /> : <div className="lp-launch-img lp-placeholder" />}
        <div>
          <strong>{file ? file.name : "Token image"}</strong>
          <div className="lp-muted lp-small">Drag &amp; drop, or <label className="lp-link-btn">pick a file<input type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp" onChange={(e) => pickFile(e.target.files?.[0] ?? null)} /></label> — png, jpg, gif or webp, max 5 MB. No image handy? Paste a URL under “More details”.</div>
        </div>
      </div>

      <label className="lp-field"><span>Description</span><textarea value={form.description} onChange={set("description")} maxLength={1000} rows={3} placeholder="What is this token about? (optional)" /></label>

      <div className="lp-mint-line">
        <span className="lp-muted lp-small">Mint suffix</span>
        {([DEFAULT_MINT_SUFFIX, "LEAN"] as MintSuffix[]).map((s) => (
          <button key={s} type="button" className={`lp-chip-btn ${suffix === s ? "lp-on" : ""}`} onClick={() => setSuffix(s)}>…{s}</button>
        ))}
        <span className="lp-small">
          {!basicsValid ? <span className="lp-muted">grinds automatically once name + ticker are set · {describeExpectedTries(suffix)}</span>
            : grind.status === "grinding" ? <span className="lp-grind-status">grinding mint… {grind.tries.toLocaleString()} tries</span>
            : grind.status === "ready" ? <span className="lp-grind-status">mint ready · ends in {suffix} · {shortKey(grind.address ?? "")}</span>
            : null}
        </span>
      </div>

      <button type="button" className="lp-link-btn lp-advanced-toggle" onClick={() => setShowAdvanced((v) => !v)}>
        {showAdvanced || hasAdvancedContent(form) ? "▾" : "▸"} Socials &amp; image URL (optional)
      </button>
      {(showAdvanced || hasAdvancedContent(form)) ? (
        <div className="lp-advanced">
          <label className="lp-field"><span>Image URL (instead of an upload)</span><input value={form.imageUrl} onChange={set("imageUrl")} placeholder="https://…" /></label>
          <div className="lp-grid-2">
            <label className="lp-field"><span>Website</span><input value={form.website} onChange={set("website")} /></label>
            <label className="lp-field"><span>Twitter / X</span><input value={form.twitter} onChange={set("twitter")} /></label>
            <label className="lp-field"><span>Telegram</span><input value={form.telegram} onChange={set("telegram")} /></label>
            <label className="lp-field"><span>Discord</span><input value={form.discord} onChange={set("discord")} /></label>
          </div>
        </div>
      ) : null}

      <div className="lp-review">
        <div><span>Supply</span><strong>1B tokens · 6 decimals · fixed</strong></div>
        <div><span>Authorities</span><strong>Mint authority moves to the curve at creation · no creator allocation</strong></div>
        <div><span>Bonding</span><strong>Graduates at 85 SOL raised → Raydium CPMM</strong></div>
        <div><span>Metadata</span><strong>Assembled &amp; hosted by Lever from this form</strong></div>
        {cost ? (
          <>
            <div><span>Account rent (refundable)</span><strong>{fmtSol(cost.mintRent + cost.tokenRent + cost.curveRent + cost.metadataRent)}</strong></div>
            <div><span>Network fee (est.)</span><strong>{fmtSol(cost.networkFeeEstimate)}</strong></div>
            <div className="lp-review-total"><span>Total to launch</span><strong>{fmtSol(cost.total)}</strong></div>
          </>
        ) : <div><span>Total to launch</span><strong className="lp-muted">fetching rent…</strong></div>}
      </div>

      {!ready && errors.length ? <p className="lp-muted lp-small">{errors[0]}</p> : null}
      <button className="lp-btn lp-btn-primary lp-wide" disabled={busy || !ready || grind.status !== "ready"} onClick={launch}>
        {buttonLabel}
      </button>
      <p className="lp-muted lp-small lp-center">You sign in your own wallet. Nothing is sent until you confirm.</p>
    </div>
  );
}
