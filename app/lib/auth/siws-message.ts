/**
 * Sign-In With Solana (SIWS) message format.
 *
 * Implements the canonical SIWS text message (the format popularised by
 * Phantom / the Solana wallet ecosystem and mirrored by the Wallet Standard
 * `solana:signIn` feature):
 *
 *   ${domain} wants you to sign in with your Solana account:
 *   ${address}
 *
 *   ${statement}
 *
 *   URI: ${uri}
 *   Version: 1
 *   Chain ID: ${chainId}
 *   Nonce: ${nonce}
 *   Issued At: ${issuedAt}
 *   Expiration Time: ${expirationTime}   (optional)
 *
 * This module is isomorphic (no Node-only APIs) so it can build and parse
 * messages on the client and validate them again on the server. Signature
 * verification itself lives in `siws-server.ts`.
 */

/** CAIP-2 chain id for Solana devnet — the cluster this app runs on. */
export const SIWS_DEVNET_CHAIN_ID = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
/** CAIP-2 chain id for Solana mainnet-beta. */
export const SIWS_MAINNET_CHAIN_ID = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

export const SIWS_VERSION = "1";
export const SIWS_STATEMENT =
  "Sign in to Lever to prove you control this wallet. This does not submit a transaction or spend any funds.";

export interface SiwsInput {
  /** RFC 4501 dns authority of the requesting origin, e.g. "lever.clawdcompute.us". */
  domain: string;
  /** Base58 Solana account address being signed in. */
  address: string;
  /** Human-readable statement shown to the user. Defaults to SIWS_STATEMENT. */
  statement?: string;
  /** URI of the requesting origin. */
  uri: string;
  /** CAIP-2 chain id. Defaults to devnet for this app. */
  chainId?: string;
  /** Server-issued, single-use nonce (see siws-server.ts). */
  nonce: string;
  /** ISO 8601 issuance timestamp. */
  issuedAt: string;
  /** Optional ISO 8601 expiration timestamp. */
  expirationTime?: string;
}

export interface ParsedSiwsMessage extends Required<Omit<SiwsInput, "expirationTime">> {
  expirationTime?: string;
  version: string;
}

const HEADER_SUFFIX = " wants you to sign in with your Solana account:";

/** Serialize a SIWS input into the exact text the wallet is asked to sign. */
export function createSiwsMessage(input: SiwsInput): string {
  const statement = input.statement ?? SIWS_STATEMENT;
  const chainId = input.chainId ?? SIWS_DEVNET_CHAIN_ID;
  const lines = [
    `${input.domain}${HEADER_SUFFIX}`,
    input.address,
    "",
    statement,
    "",
    `URI: ${input.uri}`,
    `Version: ${SIWS_VERSION}`,
    `Chain ID: ${chainId}`,
    `Nonce: ${input.nonce}`,
    `Issued At: ${input.issuedAt}`,
  ];
  if (input.expirationTime) lines.push(`Expiration Time: ${input.expirationTime}`);
  return lines.join("\n");
}

/**
 * Parse a signed SIWS message back into its fields. Returns null when the
 * text does not conform to the format — callers must treat a null parse as a
 * hard failure, never fall back to trusting the raw fields.
 */
export function parseSiwsMessage(text: string): ParsedSiwsMessage | null {
  const lines = text.split("\n");
  if (lines.length < 9) return null;
  const [header, address, blank1, statement, blank2, ...rest] = lines;
  if (!header.endsWith(HEADER_SUFFIX)) return null;
  const domain = header.slice(0, -HEADER_SUFFIX.length);
  if (!domain || blank1 !== "" || blank2 !== "" || !address) return null;

  const fields = new Map<string, string>();
  for (const line of rest) {
    const sep = line.indexOf(": ");
    if (sep <= 0) return null;
    fields.set(line.slice(0, sep), line.slice(sep + 2));
  }

  const uri = fields.get("URI");
  const version = fields.get("Version");
  const chainId = fields.get("Chain ID");
  const nonce = fields.get("Nonce");
  const issuedAt = fields.get("Issued At");
  if (!uri || !version || !chainId || !nonce || !issuedAt) return null;

  return {
    domain,
    address,
    statement,
    uri,
    version,
    chainId,
    nonce,
    issuedAt,
    expirationTime: fields.get("Expiration Time"),
  };
}

export interface SiwsValidationContext {
  /** Domain the server expects the message to be addressed to. */
  expectedDomain: string;
  /** Chain id the server expects. */
  expectedChainId?: string;
  /** Current time in ms (injectable for tests). */
  now?: number;
  /** Maximum age of `Issued At` before the message is stale. */
  maxAgeMs?: number;
}

export const SIWS_DEFAULT_MAX_AGE_MS = 10 * 60 * 1_000;

/**
 * Validate the *contents* of a parsed SIWS message (domain, version, chain,
 * address shape, freshness). Signature and nonce checks are separate steps in
 * siws-server.ts — all three must pass before a session is issued.
 */
export function validateSiwsMessage(
  parsed: ParsedSiwsMessage,
  context: SiwsValidationContext,
): { ok: true } | { ok: false; error: string } {
  if (parsed.domain !== context.expectedDomain) {
    return { ok: false, error: `SIWS domain mismatch: expected ${context.expectedDomain}` };
  }
  if (parsed.version !== SIWS_VERSION) {
    return { ok: false, error: `Unsupported SIWS version: ${parsed.version}` };
  }
  const expectedChainId = context.expectedChainId ?? SIWS_DEVNET_CHAIN_ID;
  if (parsed.chainId !== expectedChainId) {
    return { ok: false, error: `SIWS chain mismatch: expected ${expectedChainId}` };
  }
  // Base58 alphabet, 32–44 chars — a Solana public key.
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(parsed.address)) {
    return { ok: false, error: "SIWS address is not a valid Solana public key" };
  }
  const now = context.now ?? Date.now();
  const issuedAtMs = Date.parse(parsed.issuedAt);
  if (Number.isNaN(issuedAtMs)) return { ok: false, error: "SIWS Issued At is not a valid timestamp" };
  const maxAgeMs = context.maxAgeMs ?? SIWS_DEFAULT_MAX_AGE_MS;
  if (issuedAtMs > now + 60_000) return { ok: false, error: "SIWS message was issued in the future" };
  if (now - issuedAtMs > maxAgeMs) return { ok: false, error: "SIWS message has expired" };
  if (parsed.expirationTime) {
    const expiresMs = Date.parse(parsed.expirationTime);
    if (Number.isNaN(expiresMs)) return { ok: false, error: "SIWS Expiration Time is not a valid timestamp" };
    if (expiresMs <= now) return { ok: false, error: "SIWS message has expired" };
  }
  return { ok: true };
}
