/**
 * Server-side SIWS: nonce issuance/consumption, ed25519 signature
 * verification, and session-token issuance.
 *
 * Node runtime only (uses node:crypto). API routes that import this module
 * must export `runtime = "nodejs"`.
 *
 * Security properties:
 * - Nonces are 32 random bytes, bound to the wallet address they were issued
 *   for, expire after NONCE_TTL_MS, and are consumed on first use — a nonce
 *   can never be replayed, even with a valid signature.
 * - Signatures are verified with ed25519 against the address in the signed
 *   message itself; the message contents are re-validated server-side
 *   (domain, chain, freshness) before any session exists.
 * - Sessions are stateless HMAC-SHA256-signed tokens (address + expiry).
 *   The signing secret comes from SIWS_SESSION_SECRET; when unset (local
 *   dev), an ephemeral per-process secret is generated so the flow still
 *   works, at the cost of sessions not surviving a restart.
 */

import {
  createHmac,
  createPublicKey,
  randomBytes,
  timingSafeEqual,
  verify as cryptoVerify,
} from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import {
  parseSiwsMessage,
  validateSiwsMessage,
  type SiwsInput,
} from "@/app/lib/auth/siws-message";
import { recordSiwsSignIn } from "@/app/lib/auth/user-registry";

export const NONCE_TTL_MS = 5 * 60 * 1_000;
export const SIWS_SESSION_TTL_MS = 24 * 60 * 60 * 1_000;
export const SIWS_SESSION_COOKIE = "lever_siws_session";

interface PendingNonce {
  address: string;
  expiresAt: number;
}

const pendingNonces = new Map<string, PendingNonce>();

function pruneExpiredNonces(now: number): void {
  for (const [nonce, pending] of pendingNonces) {
    if (pending.expiresAt <= now) pendingNonces.delete(nonce);
  }
}

/** Issue a fresh single-use nonce bound to `address`. */
export function issueSiwsNonce(address: string, now = Date.now()): { nonce: string; expiresAt: number } {
  pruneExpiredNonces(now);
  const nonce = randomBytes(32).toString("base64url");
  const expiresAt = now + NONCE_TTL_MS;
  pendingNonces.set(nonce, { address, expiresAt });
  return { nonce, expiresAt };
}

/**
 * Consume a nonce: returns true exactly once for a live nonce issued for
 * `address`. Any later call with the same nonce returns false (replay).
 */
export function consumeSiwsNonce(nonce: string, address: string, now = Date.now()): boolean {
  const pending = pendingNonces.get(nonce);
  if (!pending) return false;
  pendingNonces.delete(nonce);
  if (pending.expiresAt <= now) return false;
  return pending.address === address;
}

export function resetSiwsNoncesForTests(): void {
  pendingNonces.clear();
}

/** Verify an ed25519 signature over the UTF-8 message bytes. */
export function verifyEd25519Signature(input: {
  message: string;
  /** Base64-encoded 64-byte ed25519 signature. */
  signatureBase64: string;
  /** Base58 Solana address whose key must have produced the signature. */
  address: string;
}): boolean {
  let publicKeyBytes: Buffer;
  try {
    publicKeyBytes = Buffer.from(new PublicKey(input.address).toBytes());
  } catch {
    return false;
  }
  const signature = Buffer.from(input.signatureBase64, "base64");
  if (signature.length !== 64) return false;
  // SPKI DER prefix for an Ed25519 public key, followed by the raw 32 bytes.
  const spki = Buffer.concat([
    Buffer.from("302a300506032b6570032100", "hex"),
    publicKeyBytes,
  ]);
  const key = createPublicKey({ key: spki, format: "der", type: "spki" });
  return cryptoVerify(null, Buffer.from(input.message, "utf8"), key, signature);
}

export interface SiwsSession {
  address: string;
  issuedAt: number;
  expiresAt: number;
}

let ephemeralSecret: Buffer | null = null;

export function siwsSessionSecret(): Buffer {
  const configured = process.env.SIWS_SESSION_SECRET;
  if (configured) return Buffer.from(configured, "utf8");
  if (!ephemeralSecret) ephemeralSecret = randomBytes(32);
  return ephemeralSecret;
}

export function createSiwsSessionToken(address: string, now = Date.now()): { token: string; session: SiwsSession } {
  const session: SiwsSession = { address, issuedAt: now, expiresAt: now + SIWS_SESSION_TTL_MS };
  const payload = Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
  const mac = createHmac("sha256", siwsSessionSecret()).update(payload).digest("base64url");
  return { token: `${payload}.${mac}`, session };
}

export function verifySiwsSessionToken(token: string, now = Date.now()): SiwsSession | null {
  const [payload, mac] = token.split(".");
  if (!payload || !mac) return null;
  const expected = createHmac("sha256", siwsSessionSecret()).update(payload).digest("base64url");
  const macBuf = Buffer.from(mac);
  const expectedBuf = Buffer.from(expected);
  if (macBuf.length !== expectedBuf.length || !timingSafeEqual(macBuf, expectedBuf)) return null;
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SiwsSession;
    if (typeof session.address !== "string" || session.expiresAt <= now) return null;
    return session;
  } catch {
    return null;
  }
}

export type VerifySiwsSignInResult =
  | { ok: true; session: SiwsSession; token: string; isNewUser: boolean }
  | { ok: false; error: string };

/**
 * The full server-side SIWS verification pipeline — the ONLY path that turns
 * a signed message into a session:
 *   parse → validate fields → consume nonce (single-use) → verify signature
 *   → record the sign-in (user-registry choke point) → issue session token.
 */
export function verifySiwsSignIn(input: {
  message: string;
  signatureBase64: string;
  expectedDomain: string;
  expectedChainId?: string;
  now?: number;
}): VerifySiwsSignInResult {
  const now = input.now ?? Date.now();
  const parsed = parseSiwsMessage(input.message);
  if (!parsed) return { ok: false, error: "Message is not a valid SIWS message" };

  const validation = validateSiwsMessage(parsed, {
    expectedDomain: input.expectedDomain,
    expectedChainId: input.expectedChainId,
    now,
  });
  if (!validation.ok) return validation;

  if (!consumeSiwsNonce(parsed.nonce, parsed.address, now)) {
    return { ok: false, error: "SIWS nonce is unknown, expired, or already used" };
  }

  const signatureOk = verifyEd25519Signature({
    message: input.message,
    signatureBase64: input.signatureBase64,
    address: parsed.address,
  });
  if (!signatureOk) return { ok: false, error: "SIWS signature verification failed" };

  // ── Choke point ──────────────────────────────────────────────────────────
  // Every verified sign-in is recorded here and nowhere else. This is the
  // hook point for the future first-100-users cap (see user-registry.ts).
  const { isNewUser } = recordSiwsSignIn(parsed.address, now);

  const { token, session } = createSiwsSessionToken(parsed.address, now);
  return { ok: true, session, token, isNewUser };
}

/** Shape the nonce endpoint returns so the client can build its message. */
export function siwsInputForNonce(input: {
  domain: string;
  uri: string;
  address: string;
  chainId?: string;
  now?: number;
}): { input: SiwsInput; expiresAt: number } {
  const now = input.now ?? Date.now();
  const { nonce, expiresAt } = issueSiwsNonce(input.address, now);
  return {
    input: {
      domain: input.domain,
      address: input.address,
      uri: input.uri,
      chainId: input.chainId,
      nonce,
      issuedAt: new Date(now).toISOString(),
      expirationTime: new Date(expiresAt).toISOString(),
    },
    expiresAt,
  };
}
