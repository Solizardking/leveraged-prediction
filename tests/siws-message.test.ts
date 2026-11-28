import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import {
  createSiwsMessage,
  parseSiwsMessage,
  validateSiwsMessage,
  SIWS_DEVNET_CHAIN_ID,
  SIWS_STATEMENT,
} from "@/app/lib/auth/siws-message";

const address = Keypair.generate().publicKey.toBase58();
const issuedAt = new Date("2026-11-28T20:00:00.000Z");

function baseInput() {
  return {
    domain: "lever.clawdcompute.us",
    address,
    uri: "https://lever.clawdcompute.us",
    nonce: "test-nonce-123",
    issuedAt: issuedAt.toISOString(),
  };
}

describe("SIWS message construction", () => {
  it("builds the canonical SIWS text format", () => {
    const message = createSiwsMessage(baseInput());
    expect(message).toBe(
      [
        "lever.clawdcompute.us wants you to sign in with your Solana account:",
        address,
        "",
        SIWS_STATEMENT,
        "",
        "URI: https://lever.clawdcompute.us",
        "Version: 1",
        `Chain ID: ${SIWS_DEVNET_CHAIN_ID}`,
        "Nonce: test-nonce-123",
        "Issued At: 2026-11-28T20:00:00.000Z",
      ].join("\n"),
    );
  });

  it("includes the expiration time only when provided", () => {
    const withExpiry = createSiwsMessage({
      ...baseInput(),
      expirationTime: "2026-11-28T20:05:00.000Z",
    });
    expect(withExpiry.endsWith("Expiration Time: 2026-11-28T20:05:00.000Z")).toBe(true);
    expect(createSiwsMessage(baseInput())).not.toContain("Expiration Time");
  });

  it("round-trips through the parser", () => {
    const parsed = parseSiwsMessage(createSiwsMessage(baseInput()));
    expect(parsed).not.toBeNull();
    expect(parsed).toMatchObject({
      domain: "lever.clawdcompute.us",
      address,
      statement: SIWS_STATEMENT,
      uri: "https://lever.clawdcompute.us",
      version: "1",
      chainId: SIWS_DEVNET_CHAIN_ID,
      nonce: "test-nonce-123",
      issuedAt: "2026-11-28T20:00:00.000Z",
    });
  });

  it("rejects non-SIWS text", () => {
    expect(parseSiwsMessage("sign this please")).toBeNull();
    expect(parseSiwsMessage("")).toBeNull();
    expect(
      parseSiwsMessage(createSiwsMessage(baseInput()).replace("Nonce: ", "Nonce; ")),
    ).toBeNull();
  });
});

describe("SIWS message validation", () => {
  const now = issuedAt.getTime() + 60_000;

  it("accepts a fresh, correctly addressed message", () => {
    const parsed = parseSiwsMessage(createSiwsMessage(baseInput()))!;
    expect(validateSiwsMessage(parsed, { expectedDomain: "lever.clawdcompute.us", now })).toEqual({ ok: true });
  });

  it("rejects a domain mismatch (phishing guard)", () => {
    const parsed = parseSiwsMessage(createSiwsMessage(baseInput()))!;
    const result = validateSiwsMessage(parsed, { expectedDomain: "evil.example.com", now });
    expect(result.ok).toBe(false);
  });

  it("rejects a stale message", () => {
    const parsed = parseSiwsMessage(createSiwsMessage(baseInput()))!;
    const result = validateSiwsMessage(parsed, {
      expectedDomain: "lever.clawdcompute.us",
      now: issuedAt.getTime() + 11 * 60_000,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("expired");
  });

  it("rejects an expired message with an explicit expiration time", () => {
    const parsed = parseSiwsMessage(
      createSiwsMessage({ ...baseInput(), expirationTime: "2026-11-28T20:00:30.000Z" }),
    )!;
    const result = validateSiwsMessage(parsed, { expectedDomain: "lever.clawdcompute.us", now });
    expect(result.ok).toBe(false);
  });
});
