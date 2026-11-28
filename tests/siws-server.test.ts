import { beforeEach, describe, expect, it } from "vitest";
import nacl from "tweetnacl";
import { Keypair } from "@solana/web3.js";
import { createSiwsMessage } from "@/app/lib/auth/siws-message";
import {
  consumeSiwsNonce,
  issueSiwsNonce,
  resetSiwsNoncesForTests,
  siwsInputForNonce,
  verifyEd25519Signature,
  verifySiwsSessionToken,
  verifySiwsSignIn,
} from "@/app/lib/auth/siws-server";
import {
  getSiwsUser,
  knownUserCount,
  resetSiwsUserRegistryForTests,
} from "@/app/lib/auth/user-registry";

const DOMAIN = "lever.clawdcompute.us";
const URI = "https://lever.clawdcompute.us";
const NOW = Date.parse("2026-11-28T20:00:00.000Z");

function signMessage(keypair: Keypair, message: string): string {
  const signature = nacl.sign.detached(new TextEncoder().encode(message), keypair.secretKey);
  return Buffer.from(signature).toString("base64");
}

/** Full happy-path fixture: server issues nonce → wallet signs → base64 sig. */
function signedAttempt(keypair: Keypair, now = NOW) {
  const { input } = siwsInputForNonce({
    domain: DOMAIN,
    uri: URI,
    address: keypair.publicKey.toBase58(),
    now,
  });
  const message = createSiwsMessage(input);
  return { message, signature: signMessage(keypair, message) };
}

beforeEach(() => {
  resetSiwsNoncesForTests();
  resetSiwsUserRegistryForTests();
});

describe("SIWS nonces", () => {
  it("are single-use: first consume succeeds, replay fails", () => {
    const keypair = Keypair.generate();
    const address = keypair.publicKey.toBase58();
    const { nonce } = issueSiwsNonce(address, NOW);
    expect(consumeSiwsNonce(nonce, address, NOW)).toBe(true);
    expect(consumeSiwsNonce(nonce, address, NOW)).toBe(false);
  });

  it("cannot be consumed for a different address", () => {
    const { nonce } = issueSiwsNonce(Keypair.generate().publicKey.toBase58(), NOW);
    const other = Keypair.generate().publicKey.toBase58();
    expect(consumeSiwsNonce(nonce, other, NOW)).toBe(false);
  });

  it("expire after the TTL", () => {
    const address = Keypair.generate().publicKey.toBase58();
    const { nonce } = issueSiwsNonce(address, NOW);
    expect(consumeSiwsNonce(nonce, address, NOW + 6 * 60_000)).toBe(false);
  });
});

describe("ed25519 signature verification", () => {
  it("accepts a genuine wallet signature", () => {
    const keypair = Keypair.generate();
    const message = "lever sign-in test";
    expect(
      verifyEd25519Signature({
        message,
        signatureBase64: signMessage(keypair, message),
        address: keypair.publicKey.toBase58(),
      }),
    ).toBe(true);
  });

  it("rejects a signature from a different key", () => {
    const signer = Keypair.generate();
    const impostor = Keypair.generate();
    const message = "lever sign-in test";
    expect(
      verifyEd25519Signature({
        message,
        signatureBase64: signMessage(signer, message),
        address: impostor.publicKey.toBase58(),
      }),
    ).toBe(false);
  });
});

describe("verifySiwsSignIn (full pipeline)", () => {
  it("issues a session for a valid sign-in and records the user once", () => {
    const keypair = Keypair.generate();
    const { message, signature } = signedAttempt(keypair);
    const result = verifySiwsSignIn({
      message,
      signatureBase64: signature,
      expectedDomain: DOMAIN,
      now: NOW,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.session.address).toBe(keypair.publicKey.toBase58());
    expect(result.isNewUser).toBe(true);
    expect(verifySiwsSessionToken(result.token, NOW)?.address).toBe(keypair.publicKey.toBase58());

    // The user-registry choke point saw exactly this wallet, once.
    expect(knownUserCount()).toBe(1);
    expect(getSiwsUser(keypair.publicKey.toBase58())?.signInCount).toBe(1);
  });

  it("rejects a tampered message even with the original signature", () => {
    const keypair = Keypair.generate();
    const { message, signature } = signedAttempt(keypair);
    const tampered = message.replace("Sign in to Lever", "Sign in to Evil");
    const result = verifySiwsSignIn({
      message: tampered,
      signatureBase64: signature,
      expectedDomain: DOMAIN,
      now: NOW,
    });
    expect(result.ok).toBe(false);
    expect(knownUserCount()).toBe(0);
  });

  it("rejects a signature made over a different message", () => {
    const keypair = Keypair.generate();
    const { message } = signedAttempt(keypair);
    const result = verifySiwsSignIn({
      message,
      signatureBase64: signMessage(keypair, "some other message"),
      expectedDomain: DOMAIN,
      now: NOW,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects nonce replay: the same signed message cannot sign in twice", () => {
    const keypair = Keypair.generate();
    const attempt = signedAttempt(keypair);
    const first = verifySiwsSignIn({
      message: attempt.message,
      signatureBase64: attempt.signature,
      expectedDomain: DOMAIN,
      now: NOW,
    });
    expect(first.ok).toBe(true);
    const replay = verifySiwsSignIn({
      message: attempt.message,
      signatureBase64: attempt.signature,
      expectedDomain: DOMAIN,
      now: NOW,
    });
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.error).toContain("nonce");
    // The replay did not create a second user record or sign-in count.
    expect(getSiwsUser(keypair.publicKey.toBase58())?.signInCount).toBe(1);
  });

  it("rejects a message addressed to a different domain", () => {
    const keypair = Keypair.generate();
    const { input } = siwsInputForNonce({
      domain: "evil.example.com",
      uri: "https://evil.example.com",
      address: keypair.publicKey.toBase58(),
      now: NOW,
    });
    const message = createSiwsMessage(input);
    const result = verifySiwsSignIn({
      message,
      signatureBase64: signMessage(keypair, message),
      expectedDomain: DOMAIN,
      now: NOW,
    });
    expect(result.ok).toBe(false);
  });

  it("counts a returning wallet as the same user on a fresh sign-in", () => {
    const keypair = Keypair.generate();
    const first = signedAttempt(keypair);
    expect(
      verifySiwsSignIn({ message: first.message, signatureBase64: first.signature, expectedDomain: DOMAIN, now: NOW }).ok,
    ).toBe(true);
    const second = signedAttempt(keypair, NOW + 60_000);
    const result = verifySiwsSignIn({
      message: second.message,
      signatureBase64: second.signature,
      expectedDomain: DOMAIN,
      now: NOW + 60_000,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.isNewUser).toBe(false);
    expect(knownUserCount()).toBe(1);
    expect(getSiwsUser(keypair.publicKey.toBase58())?.signInCount).toBe(2);
  });
});

describe("SIWS session tokens", () => {
  it("rejects a tampered token", () => {
    const keypair = Keypair.generate();
    const { message, signature } = signedAttempt(keypair);
    const result = verifySiwsSignIn({
      message,
      signatureBase64: signature,
      expectedDomain: DOMAIN,
      now: NOW,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [payload, mac] = result.token.split(".");
    const forgedPayload = Buffer.from(
      JSON.stringify({ address: Keypair.generate().publicKey.toBase58(), issuedAt: NOW, expiresAt: NOW + 86_400_000 }),
    ).toString("base64url");
    expect(verifySiwsSessionToken(`${forgedPayload}.${mac}`, NOW)).toBeNull();
    expect(verifySiwsSessionToken(`${payload}.deadbeef`, NOW)).toBeNull();
    expect(verifySiwsSessionToken(result.token, NOW + 25 * 60 * 60_000)).toBeNull();
  });
});
