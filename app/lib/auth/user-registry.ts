/**
 * SIWS user registry — the single choke point for sign-in accounting.
 *
 * `recordSiwsSignIn` is called from exactly one place: the SIWS verify route
 * (`app/api/auth/verify/route.ts`), after the wallet signature has been
 * verified and the server nonce consumed. Every authenticated Lever user
 * passes through here exactly once per sign-in, and `firstSeenAt` marks the
 * moment a wallet becomes a known user.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * FUTURE 100-USER CAP HOOK: this module is where the cap belongs.
 * `knownUserCount()` is the counter a cap would compare against, and
 * `recordSiwsSignIn` returning `isNewUser: true` is the event a cap would
 * gate on (reject new sign-ins once the count reaches the cap, while letting
 * already-known wallets keep signing in). No cap is enforced today — the
 * dev is still deciding the design.
 * ──────────────────────────────────────────────────────────────────────────
 *
 * Storage is an in-process map for now (matching the faucet cooldown store's
 * pattern in app/lib/live/devnet-faucet.ts). It resets on process restart;
 * swapping in the indexer/Postgres store later only touches this file.
 */

export interface SiwsUserRecord {
  address: string;
  firstSeenAt: number;
  lastSeenAt: number;
  signInCount: number;
}

const users = new Map<string, SiwsUserRecord>();

export interface RecordSiwsSignInResult {
  record: SiwsUserRecord;
  /** True when this sign-in is the first time this wallet has ever signed in. */
  isNewUser: boolean;
}

export function recordSiwsSignIn(address: string, now = Date.now()): RecordSiwsSignInResult {
  const existing = users.get(address);
  if (existing) {
    existing.lastSeenAt = now;
    existing.signInCount += 1;
    return { record: existing, isNewUser: false };
  }
  const record: SiwsUserRecord = {
    address,
    firstSeenAt: now,
    lastSeenAt: now,
    signInCount: 1,
  };
  users.set(address, record);
  return { record, isNewUser: true };
}

export function getSiwsUser(address: string): SiwsUserRecord | null {
  return users.get(address) ?? null;
}

/** Number of distinct wallets that have ever completed a verified SIWS sign-in. */
export function knownUserCount(): number {
  return users.size;
}

export function resetSiwsUserRegistryForTests(): void {
  users.clear();
}
