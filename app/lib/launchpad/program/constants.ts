import { PublicKey } from "@solana/web3.js";

/**
 * Our bonding-curve program (SolanaOS Lean, mainnet).
 * Every value here is ours: program + Global were read from chain and the
 * program's own Lean source (solana-os-lean-programs, Curve.lean).
 */
export const CURVE_PROGRAM_ID = new PublicKey("Ce7VhHqg6URfPTLqQHafQuZ2GVjE7mbys2Tq2H8kHvxn");
export const GLOBAL_ADDRESS = new PublicKey("8qZ3ESEj6cKEfRqm83sK9FKL6ErHWpSAqa1m47JcckHC");

export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
export const RAYDIUM_CPMM_ID = new PublicKey("CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C");
export const WSOL_MINT = new PublicKey("So11111111111111111111111111111111111111112");
export const INSTRUCTIONS_SYSVAR = new PublicKey("Sysvar1nstructions1111111111111111111111111");

/** Instruction discriminators (single byte, program order). */
export const Op = {
  InitGlobal: 0,
  CreateCurve: 1,
  InitPosition: 2,
  Buy: 3,
  Sell: 4,
  Migrate: 5,
  SettleBegin: 6,
  SettleVerify: 7,
  Redeem: 8,
} as const;

/** Curve lifecycle states stored at offset 120. */
export const CurveStatus = ["active", "frozen", "settled", "settling"] as const;
export type CurveStatusName = (typeof CurveStatus)[number];

/** Fixed launch economics, set by the program itself at CreateCurve. */
export const TOTAL_SUPPLY = 1_000_000_000_000_000n; // 1B tokens at 6 decimals
export const VIRTUAL_TOKEN = 1_073_000_000_000_000n;
export const VIRTUAL_SOL = 30_000_000_000n; // 30 SOL in lamports
export const TOKEN_DECIMALS = 6;
export const TOTAL_TOKENS = 1_000_000_000; // whole tokens

/** Slot the curve program was deployed at — indexer coverage floor. */
export const PROGRAM_DEPLOY_SLOT = 479496929;

export const GLOBAL_LEN = 192;
export const CURVE_LEN = 536;
export const CURVE_LEN_LEGACY = 408;
export const POSITION_LEN = 72;
export const MINT_LEN = 82;
export const TOKEN_ACCOUNT_LEN = 165;

/** Custody authority PDA seed: ["cust", curve]. */
export const CUSTODY_SEED = "cust";

export const LAMPORTS_PER_SOL = 1_000_000_000n;

/** Mint suffix rule (dev order 2026-12-12): every launch ends in LEAN or PQ. */
export const MINT_SUFFIXES = ["PQ", "LEAN"] as const;
export type MintSuffix = (typeof MINT_SUFFIXES)[number];
export const DEFAULT_MINT_SUFFIX: MintSuffix = "PQ";
