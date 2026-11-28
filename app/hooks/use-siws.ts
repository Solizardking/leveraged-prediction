"use client";

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { createSiwsMessage, type SiwsInput } from "@/app/lib/auth/siws-message";

export type SiwsStatus = "idle" | "requesting-nonce" | "awaiting-signature" | "verifying" | "signed-in" | "error";

export interface SiwsClientSession {
  address: string;
  expiresAt: string;
  isNewUser?: boolean;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Sign-In With Solana client flow.
 *
 * After the wallet connects, `signIn()` runs the full SIWS round-trip:
 *   1. POST /api/auth/nonce   — server issues a single-use nonce bound to
 *      this wallet and returns the SIWS message fields.
 *   2. wallet.signMessage     — the user signs the human-readable SIWS text.
 *   3. POST /api/auth/verify  — the server verifies the ed25519 signature
 *      against the wallet pubkey and sets the session cookie.
 * The session is therefore established from the VERIFIED signature, never
 * from the wallet connection alone. On mount (and whenever the wallet
 * changes) the hook checks GET /api/auth/session so a still-valid cookie
 * restores the signed-in state without re-signing.
 *
 * This sign-in is independent of the on-chain play session
 * (useGameSession): SIWS proves wallet control to the web app; the on-chain
 * session still governs play allowances.
 */
export function useSiws() {
  const wallet = useWallet();
  const [status, setStatus] = useState<SiwsStatus>("idle");
  const [session, setSession] = useState<SiwsClientSession | null>(null);
  const [error, setError] = useState<string | null>(null);

  const address = wallet.publicKey?.toBase58() ?? null;

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/session", { credentials: "same-origin" });
      if (!response.ok) {
        setSession(null);
        return;
      }
      const body = (await response.json()) as { address: string; expiresAt: string };
      // A cookie for a different wallet (user switched accounts) is stale.
      if (address && body.address !== address) {
        setSession(null);
        return;
      }
      setSession({ address: body.address, expiresAt: body.expiresAt });
      setStatus("signed-in");
    } catch {
      setSession(null);
    }
  }, [address]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signIn = useCallback(async () => {
    if (!address) {
      setError("Connect a wallet before signing in");
      setStatus("error");
      return false;
    }
    if (!wallet.signMessage) {
      setError("This wallet does not support message signing, which Sign-In With Solana requires");
      setStatus("error");
      return false;
    }
    setError(null);
    try {
      setStatus("requesting-nonce");
      const nonceResponse = await fetch("/api/auth/nonce", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address }),
      });
      if (!nonceResponse.ok) throw new Error("Could not get a sign-in nonce from the server");
      const { input } = (await nonceResponse.json()) as { input: SiwsInput };
      const message = createSiwsMessage(input);

      setStatus("awaiting-signature");
      const signature = await wallet.signMessage(new TextEncoder().encode(message));

      setStatus("verifying");
      const verifyResponse = await fetch("/api/auth/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, signature: bytesToBase64(signature) }),
      });
      if (!verifyResponse.ok) {
        const body = (await verifyResponse.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "Sign-in verification failed");
      }
      const body = (await verifyResponse.json()) as SiwsClientSession;
      setSession(body);
      setStatus("signed-in");
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign-in failed");
      setStatus("error");
      return false;
    }
  }, [address, wallet]);

  const signOut = useCallback(async () => {
    await fetch("/api/auth/session", { method: "DELETE", credentials: "same-origin" }).catch(() => undefined);
    setSession(null);
    setStatus("idle");
    setError(null);
  }, []);

  return {
    signedIn: Boolean(session && address && session.address === address),
    session,
    status,
    busy: status === "requesting-nonce" || status === "awaiting-signature" || status === "verifying",
    error,
    signIn,
    signOut,
    refresh,
  };
}
