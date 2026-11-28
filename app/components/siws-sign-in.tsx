"use client";

import { useSiws } from "@/app/hooks/use-siws";

/**
 * "Sign in with Solana" control for the top bar.
 *
 * Visible once a wallet is connected: clicking runs the SIWS flow
 * (server nonce → wallet signature → server verification → session cookie).
 * When signed in it shows the verified state and offers sign-out. This is
 * separate from the on-chain play session — SIWS proves wallet control to
 * the web app itself.
 */
export function SiwsSignIn() {
  const { signedIn, busy, status, error, signIn, signOut } = useSiws();

  if (signedIn) {
    return (
      <button
        className="quiet-button"
        onClick={() => void signOut()}
        type="button"
        title="Signed in with Solana — click to sign out"
      >
        Signed in ✓ · Sign out
      </button>
    );
  }

  const label = busy
    ? status === "awaiting-signature"
      ? "Check your wallet…"
      : "Signing in…"
    : "Sign in with Solana";

  return (
    <>
      <button
        className="quiet-button"
        disabled={busy}
        onClick={() => void signIn()}
        type="button"
        title="Prove you control this wallet by signing a message — no transaction, no funds move"
      >
        {label}
      </button>
      {error ? (
        <span className="siws-error" role="alert">
          {error}
        </span>
      ) : null}
    </>
  );
}
