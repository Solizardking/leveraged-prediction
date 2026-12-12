import { DELEGATION_PROGRAM_ID } from "@magicblock-labs/ephemeral-rollups-sdk";
import {
  createAssociatedTokenAccountInstruction,
  createMintToInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  getMint,
} from "@solana/spl-token";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  sendAndConfirmTransaction,
  Transaction,
} from "@solana/web3.js";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { readLiveConfig } from "@/app/lib/live/config";
import { decodeProtocolConfig } from "@/app/lib/live/decode";
import { claimFaucetInstruction } from "@/app/lib/live/instructions";
import {
  claimReceiptPda,
  faucetStatsPda,
  marketPda,
  protocolConfigPda,
} from "@/app/lib/live/pdas";
import {
  getDelegationStatus,
  normalizeErEndpoint,
} from "@/app/lib/live/router";

export const DEVNET_FAUCET_SOL_LAMPORTS = 100_000_000;
export const DEVNET_FAUCET_USDC_MINOR = 100_000_000n;
const MAX_CONCURRENT_WALLETS = 4;
export const DEVNET_FAUCET_COOLDOWN_MS = 60_000;
const inFlightFunding = new Map<string, Promise<DevnetFaucetResult>>();
const lastFundedAt = new Map<string, number>();

export function faucetCooldownRemainingMs(wallet: string, now = Date.now()): number {
  const last = lastFundedAt.get(wallet);
  if (last === undefined) return 0;
  return Math.max(0, last + DEVNET_FAUCET_COOLDOWN_MS - now);
}

export function rememberFaucetFunding(wallet: string, now = Date.now()): void {
  lastFundedAt.set(wallet, now);
}

export function resetFaucetCooldownForTests(): void {
  lastFundedAt.clear();
  inFlightFunding.clear();
}

export interface DevnetFaucetResult {
  ok: boolean;
  wallet: string;
  mint: string;
  targetSol: number;
  targetUsdc: number;
  balances: {
    sol: number;
    baseUsdc: number;
    erUsdc: number;
    arenaUsdc: number | null;
    totalUsdc: number;
  };
  added: {
    sol: number;
    usdc: number;
  };
  signatures: {
    sol: string | null;
    usdc: string | null;
  };
  failures: {
    sol: string | null;
    usdc: string | null;
  };
  errors: string[];
}

export function isTrustedDevnetRpc(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:") return false;
    if (url.hostname === "api.devnet.solana.com") return url.pathname === "/";
    return url.hostname === "rpc.magicblock.app" && url.pathname.replace(/\/+$/, "") === "/devnet";
  } catch {
    return false;
  }
}

export function requiredTopUp(target: bigint, ...balances: bigint[]): bigint {
  const current = balances.reduce((sum, balance) => sum + balance, 0n);
  return current >= target ? 0n : target - current;
}

/// Global cap on devnet faucet claims, mirrored from the program's
/// FAUCET_CLAIM_CAP: only the first 100 wallets can ever claim.
export const FAUCET_CLAIM_CAP = 100n;

/// Reads `total_claims` out of a FaucetStats account's data (8-byte Anchor
/// discriminator, then the u64 counter little-endian). A missing or
/// truncated account means no successful claim has been recorded yet.
export function decodeFaucetTotalClaims(
  data: Buffer | Uint8Array | null | undefined,
): bigint {
  if (!data || data.length < 16) return 0n;
  return Buffer.from(data).readBigUInt64LE(8);
}

export function assertFaucetCapNotReached(totalClaims: bigint): void {
  if (totalClaims >= FAUCET_CLAIM_CAP) {
    throw new Error(
      "The first 100 faucet claims are gone — this wallet cannot claim",
    );
  }
}

/// True when log lines show Anchor error 101, InstructionFallbackNotFound:
/// the deployed program binary does not contain the instruction the client
/// tried to call (its discriminator matched no instruction and the program
/// has no fallback handler). This is the signature of a program that predates
/// `claim_faucet`, not of a claim the program evaluated and refused — cap and
/// already-claimed failures surface as their own named Anchor errors.
export function logsShowInstructionFallback(
  logs: readonly string[] | null | undefined,
): boolean {
  if (!logs) return false;
  return logs.some(
    (line) =>
      line.includes("InstructionFallbackNotFound") ||
      line.includes("Fallback functions are not supported"),
  );
}

/// Extracts that verdict from a failed send/simulate: SendTransactionError
/// carries the simulation logs, and other error shapes may embed them in the
/// message. Only the fallback verdict qualifies — every other failure keeps
/// its original error.
export function isInstructionFallbackError(cause: unknown): boolean {
  if (!cause || typeof cause !== "object") return false;
  const candidate = cause as {
    logs?: readonly string[];
    message?: string;
    transactionError?: { logs?: readonly string[]; message?: string };
  };
  if (logsShowInstructionFallback(candidate.logs)) return true;
  if (logsShowInstructionFallback(candidate.transactionError?.logs)) return true;
  const texts = [candidate.message, candidate.transactionError?.message];
  return texts.some(
    (text) =>
      typeof text === "string" &&
      (text.includes("InstructionFallbackNotFound") ||
        text.includes("Fallback functions are not supported")),
  );
}

/// Whether the deployed program has answered a `claim_faucet` call yet in
/// this process. null = not probed; the first fallback failure flips it to
/// false so later claims skip the doomed instruction without re-probing,
/// and the first success flips it to true. A process restart re-probes, so
/// a later program upgrade turns claim recording back on by itself.
let claimFaucetSupported: boolean | null = null;

export function resetClaimFaucetSupportForTests(): void {
  claimFaucetSupported = null;
}

export function isDevnetFaucetEnabled(): boolean {
  const config = readLiveConfig();
  if (!isTrustedDevnetRpc(config.baseRpcEndpoint)) return false;
  if (process.env.DEVNET_FAUCET_ENABLED === "0") return false;
  if (process.env.DEVNET_FAUCET_ENABLED === "1") return true;
  return process.env.NODE_ENV !== "production";
}

export function devnetFaucetInfo() {
  return {
    enabled: isDevnetFaucetEnabled(),
    targetSol: DEVNET_FAUCET_SOL_LAMPORTS / LAMPORTS_PER_SOL,
    targetUsdc: Number(DEVNET_FAUCET_USDC_MINOR) / 1_000_000,
  };
}

export interface FaucetClaimStatus {
  totalClaims: number | null;
  claimCap: number;
  claimsRemaining: number | null;
  alreadyClaimed: boolean | null;
}

/// Pure summary behind readFaucetClaimStatus: null inputs mean "unknown"
/// (RPC unreachable or account not yet created) and stay null, except a
/// missing stats account, which the caller passes as 0n (no claims yet).
export function summarizeFaucetClaims(
  totalClaims: bigint | null,
  alreadyClaimed: boolean | null,
): FaucetClaimStatus {
  const cap = Number(FAUCET_CLAIM_CAP);
  if (totalClaims === null) {
    return { totalClaims: null, claimCap: cap, claimsRemaining: null, alreadyClaimed };
  }
  const total = Number(totalClaims);
  return {
    totalClaims: total,
    claimCap: cap,
    claimsRemaining: Math.max(0, cap - total),
    alreadyClaimed,
  };
}

/// Reads the on-chain claim state for the claim UI: the global FaucetStats
/// counter (how many of the first 100 claims are gone) and, when a wallet
/// is given, whether its ClaimReceipt already exists. Any read failure
/// degrades to "unknown" (nulls) instead of failing the status request.
export async function readFaucetClaimStatus(
  wallet?: PublicKey,
): Promise<FaucetClaimStatus> {
  if (!isDevnetFaucetEnabled()) return summarizeFaucetClaims(null, null);
  try {
    const config = readLiveConfig();
    const connection = new Connection(config.baseRpcEndpoint, "confirmed");
    const statsPda = faucetStatsPda(config.programId);
    const receiptPda = wallet ? claimReceiptPda(config.programId, wallet) : null;
    const [statsInfo, receiptInfo] = await Promise.all([
      connection.getAccountInfo(statsPda, "confirmed"),
      receiptPda
        ? connection.getAccountInfo(receiptPda, "confirmed")
        : Promise.resolve(null),
    ]);
    const totalClaims = statsInfo && statsInfo.owner.equals(config.programId)
      ? decodeFaucetTotalClaims(statsInfo.data)
      : statsInfo
        ? null
        : 0n;
    const alreadyClaimed = wallet
      ? Boolean(receiptInfo && receiptInfo.owner.equals(config.programId))
      : null;
    return summarizeFaucetClaims(totalClaims, alreadyClaimed);
  } catch {
    return summarizeFaucetClaims(null, null);
  }
}

function expandHome(path: string): string {
  return path.startsWith("~/") ? resolve(homedir(), path.slice(2)) : resolve(path);
}

function assertKeypairBytes(secret: unknown, source: string): Uint8Array {
  if (
    !Array.isArray(secret) ||
    secret.length !== 64 ||
    !secret.every((value) => Number.isInteger(value) && value >= 0 && value <= 255)
  ) {
    throw new Error(`${source} must contain a 64-byte Solana keypair`);
  }
  return Uint8Array.from(secret);
}

export function decodeDevnetFaucetAuthorityBase64(encoded: string): Uint8Array {
  const normalized = encoded.replace(/\s+/g, "");
  if (!normalized || !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) {
    throw new Error("DEVNET_FAUCET_AUTHORITY_BASE64 is not valid base64");
  }

  const decoded = Buffer.from(normalized, "base64");
  const canonical = decoded.toString("base64").replace(/=+$/, "");
  if (canonical !== normalized.replace(/=+$/, "")) {
    throw new Error("DEVNET_FAUCET_AUTHORITY_BASE64 is not valid base64");
  }
  if (decoded.length === 64) return Uint8Array.from(decoded);

  let secret: unknown;
  try {
    secret = JSON.parse(decoded.toString("utf8")) as unknown;
  } catch {
    throw new Error(
      "DEVNET_FAUCET_AUTHORITY_BASE64 must encode raw keypair bytes or a Solana keypair JSON array",
    );
  }
  return assertKeypairBytes(secret, "DEVNET_FAUCET_AUTHORITY_BASE64");
}

async function loadAuthority(): Promise<Keypair> {
  const encoded = process.env.DEVNET_FAUCET_AUTHORITY_BASE64?.trim();
  if (encoded) {
    try {
      return Keypair.fromSecretKey(decodeDevnetFaucetAuthorityBase64(encoded));
    } catch {
      throw new Error("DEVNET_FAUCET_AUTHORITY_BASE64 does not contain a valid Solana keypair");
    }
  }

  const configuredPath =
    process.env.DEVNET_FAUCET_AUTHORITY_PATH ??
    process.env.ANCHOR_WALLET ??
    resolve(homedir(), ".config/solana/id.json");
  const secret = JSON.parse(await readFile(expandHome(configuredPath), "utf8")) as unknown;
  return Keypair.fromSecretKey(assertKeypairBytes(secret, "Devnet faucet authority file"));
}

async function readTokenAmount(
  connection: Connection,
  tokenAccount: PublicKey,
): Promise<bigint | null> {
  return (await getAccount(connection, tokenAccount, "confirmed").catch(() => null))?.amount ?? null;
}

async function fundWallet(wallet: PublicKey): Promise<DevnetFaucetResult> {
  if (!isDevnetFaucetEnabled()) {
    throw new Error("The test-funds faucet is disabled or the configured RPC is not trusted devnet");
  }

  const config = readLiveConfig();
  const baseConnection = new Connection(config.baseRpcEndpoint, "confirmed");
  const protocolConfig = protocolConfigPda(config.programId);
  const market = marketPda(config.programId, config.marketId);
  const [protocolInfo, baseMarketInfo] = await Promise.all([
    baseConnection.getAccountInfo(protocolConfig, "confirmed"),
    baseConnection.getAccountInfo(market, "confirmed"),
  ]);
  if (!protocolInfo || !protocolInfo.owner.equals(config.programId)) {
    throw new Error("ProtocolConfig is missing or has the wrong owner");
  }
  if (!baseMarketInfo || !baseMarketInfo.owner.equals(DELEGATION_PROGRAM_ID)) {
    throw new Error("Market is not delegated on the base layer");
  }

  const collateralMint = new PublicKey(
    decodeProtocolConfig(Buffer.from(protocolInfo.data)).collateralMint,
  );
  // One claim per wallet, enforced on-chain by the ClaimReceipt PDA. If the
  // receipt already exists this wallet has claimed and is refused outright,
  // before any mint or airdrop. (Pre-upgrade, receipts never exist and this
  // check is inert; the guarantee starts with the program upgrade.)
  const claimReceipt = claimReceiptPda(config.programId, wallet);
  const existingReceipt = await baseConnection.getAccountInfo(
    claimReceipt,
    "confirmed",
  );
  if (existingReceipt) {
    throw new Error(
      "This wallet has already claimed its test funds; the on-chain claim receipt prevents a second claim",
    );
  }
  // Global first-100 cap, enforced on-chain by the FaucetStats counter and
  // pre-checked here so a capped-out wallet is refused before any mint or
  // airdrop. (Pre-upgrade the stats account never exists, reads as zero
  // claims, and this check is inert; the program upgrade starts the count.)
  const faucetStats = faucetStatsPda(config.programId);
  const statsInfo = await baseConnection.getAccountInfo(faucetStats, "confirmed");
  if (statsInfo && statsInfo.owner.equals(config.programId)) {
    assertFaucetCapNotReached(decodeFaucetTotalClaims(statsInfo.data));
  }
  const route = await getDelegationStatus(config.routerEndpoint, market.toBase58());
  if (!route.isDelegated || !route.fqdn) {
    throw new Error("Router did not return the active Market ER");
  }
  const erConnection = new Connection(normalizeErEndpoint(route.fqdn), "confirmed");
  const authority = await loadAuthority();
  const mintState = await getMint(baseConnection, collateralMint, "confirmed");
  if (
    mintState.decimals !== 6 ||
    !mintState.mintAuthority ||
    !mintState.mintAuthority.equals(authority.publicKey)
  ) {
    throw new Error("Configured faucet authority cannot mint the six-decimal collateral token");
  }

  const walletTokenAccount = getAssociatedTokenAddressSync(collateralMint, wallet);
  let [baseUsdcAccount, erUsdcAccount] = await Promise.all([
    readTokenAmount(baseConnection, walletTokenAccount),
    readTokenAmount(erConnection, walletTokenAccount),
  ]);
  let baseUsdc = baseUsdcAccount ?? 0n;
  let erUsdc = erUsdcAccount ?? 0n;
  let usdcSignature: string | null = null;
  let addedUsdc = 0n;
  let usdcFailure: string | null = null;
  const errors: string[] = [];

  try {
    const usdcShortfall = requiredTopUp(DEVNET_FAUCET_USDC_MINOR, baseUsdc, erUsdc);
    if (usdcShortfall > 0n) {
      // Mint and claim receipt land in one authority-signed transaction:
      // the claim_faucet instruction creates the wallet's ClaimReceipt PDA
      // (init — a second claim fails on-chain), and the mint follows in the
      // same transaction, so funds can never arrive without the receipt.
      const buildTransaction = (includeClaim: boolean): Transaction => {
        const transaction = new Transaction();
        if (baseUsdcAccount === null) {
          transaction.add(
            createAssociatedTokenAccountInstruction(
              authority.publicKey,
              walletTokenAccount,
              wallet,
              collateralMint,
            ),
          );
        }
        if (includeClaim) {
          transaction.add(
            claimFaucetInstruction(
              config.programId,
              {
                authority: authority.publicKey,
                wallet,
                claimReceipt,
                faucetStats,
                protocolConfig,
                collateralMint,
              },
              usdcShortfall,
            ),
          );
        }
        transaction.add(
          createMintToInstruction(
            collateralMint,
            walletTokenAccount,
            authority.publicKey,
            usdcShortfall,
          ),
        );
        return transaction;
      };
      try {
        usdcSignature = await sendAndConfirmTransaction(
          baseConnection,
          buildTransaction(claimFaucetSupported !== false),
          [authority],
          { commitment: "confirmed" },
        );
        if (claimFaucetSupported === null) claimFaucetSupported = true;
      } catch (cause) {
        // The deployed program predates claim_faucet (Anchor error 101,
        // InstructionFallbackNotFound): the claim instruction can never
        // land until the program is upgraded, so fall back to the
        // pre-claim mint-only transaction instead of failing the faucet.
        // The receipt/cap pre-checks above stay inert pre-upgrade, exactly
        // as they did before the claim instruction existed, and claim
        // recording resumes on its own once an upgraded program answers.
        // Any other error (cap reached, receipt exists, RPC failure) is
        // rethrown untouched — the fallback must never mint past a refusal
        // the program actually made.
        if (
          claimFaucetSupported === false ||
          !isInstructionFallbackError(cause)
        ) {
          throw cause;
        }
        claimFaucetSupported = false;
        usdcSignature = await sendAndConfirmTransaction(
          baseConnection,
          buildTransaction(false),
          [authority],
          { commitment: "confirmed" },
        );
      }
      [baseUsdcAccount, erUsdcAccount] = await Promise.all([
        readTokenAmount(baseConnection, walletTokenAccount),
        readTokenAmount(erConnection, walletTokenAccount),
      ]);
      baseUsdc = baseUsdcAccount ?? 0n;
      erUsdc = erUsdcAccount ?? 0n;
      addedUsdc = usdcShortfall;
    }
  } catch (cause) {
    usdcFailure = cause instanceof Error ? cause.message : "Test USDC funding failed";
    errors.push(`Test USDC: ${usdcFailure}`);
  }

  let solSignature: string | null = null;
  let addedSolLamports = 0;
  let solFailure: string | null = null;
  let solLamports = await baseConnection.getBalance(wallet, "confirmed");
  try {
    const solShortfall = Math.max(0, DEVNET_FAUCET_SOL_LAMPORTS - solLamports);
    if (solShortfall > 0) {
      solSignature = await baseConnection.requestAirdrop(wallet, solShortfall);
      await baseConnection.confirmTransaction(solSignature, "confirmed");
      solLamports = await baseConnection.getBalance(wallet, "confirmed");
      addedSolLamports = solShortfall;
    }
  } catch (cause) {
    solFailure = cause instanceof Error ? cause.message : "Devnet SOL airdrop failed";
    errors.push(`Devnet SOL: ${solFailure}`);
  }

  return {
    ok: errors.length === 0,
    wallet: wallet.toBase58(),
    mint: collateralMint.toBase58(),
    targetSol: DEVNET_FAUCET_SOL_LAMPORTS / LAMPORTS_PER_SOL,
    targetUsdc: Number(DEVNET_FAUCET_USDC_MINOR) / 1_000_000,
    balances: {
      sol: solLamports / LAMPORTS_PER_SOL,
      baseUsdc: Number(baseUsdc) / 1_000_000,
      erUsdc: Number(erUsdc) / 1_000_000,
      arenaUsdc: erUsdcAccount === null
        ? null
        : Number(erUsdcAccount) / 1_000_000,
      totalUsdc: Number(baseUsdc + erUsdc) / 1_000_000,
    },
    added: {
      sol: addedSolLamports / LAMPORTS_PER_SOL,
      usdc: Number(addedUsdc) / 1_000_000,
    },
    signatures: { sol: solSignature, usdc: usdcSignature },
    failures: { sol: solFailure, usdc: usdcFailure },
    errors,
  };
}

export async function fundDevnetWallet(wallet: PublicKey): Promise<DevnetFaucetResult> {
  const key = wallet.toBase58();
  const remaining = faucetCooldownRemainingMs(key);
  if (remaining > 0) {
    throw new Error(
      `The test-funds faucet is cooling down; try again in ${Math.ceil(remaining / 1000)}s`,
    );
  }
  const existing = inFlightFunding.get(key);
  if (existing) return existing;
  if (inFlightFunding.size >= MAX_CONCURRENT_WALLETS) {
    throw new Error("The test-funds faucet is busy; try again in a few seconds");
  }
  const pending = fundWallet(wallet)
    .then((result) => {
      rememberFaucetFunding(key);
      return result;
    })
    .finally(() => inFlightFunding.delete(key));
  inFlightFunding.set(key, pending);
  return pending;
}
