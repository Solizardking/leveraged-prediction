import {
  Keypair, PublicKey, SystemProgram, TransactionInstruction,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  ATA_PROGRAM_ID, CURVE_LEN, CURVE_PROGRAM_ID, GLOBAL_ADDRESS, INSTRUCTIONS_SYSVAR,
  METADATA_PROGRAM_ID, MINT_LEN, Op, POSITION_LEN, TOKEN_ACCOUNT_LEN, TOKEN_DECIMALS,
  TOKEN_PROGRAM_ID,
} from "./constants";
import { assertMintSuffix } from "@/app/lib/launchpad/grind";

/**
 * Transaction builders for our curve program. Everything here builds
 * UNSIGNED instructions; the user's browser wallet signs. The app never
 * holds a wallet key. Ephemeral keypairs (mint / custody / curve /
 * position) are generated per-launch in the browser, exactly like the
 * program expects — the mint keypair comes from the suffix grinder.
 */

const u64le = (v: bigint): Buffer => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(v);
  return b;
};
const u32le = (v: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v);
  return b;
};
const key = (pubkey: PublicKey, isSigner: boolean, isWritable: boolean) => ({ pubkey, isSigner, isWritable });

export function custodyPda(curve: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([Buffer.from("cust"), curve.toBuffer()], CURVE_PROGRAM_ID);
}
export function metadataPda(mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    METADATA_PROGRAM_ID,
  )[0];
}

function createAccountIx(payer: PublicKey, newAccount: PublicKey, lamports: number, space: number, owner: PublicKey) {
  return SystemProgram.createAccount({ fromPubkey: payer, newAccountPubkey: newAccount, lamports, space, programId: owner });
}

/** SPL InitializeMint2: [20, decimals, authority(32), freeze-option(1)=0]. */
function initMintIx(mint: PublicKey, authority: PublicKey) {
  const data = Buffer.concat([Buffer.from([20, TOKEN_DECIMALS]), authority.toBuffer(), Buffer.from([0])]);
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [key(mint, false, true)],
    data,
  });
}

/** SPL InitializeAccount3: [18, owner(32)] — account must already be allocated to the token program. */
function initAccountIx(account: PublicKey, mint: PublicKey, owner: PublicKey) {
  const data = Buffer.concat([Buffer.from([18]), owner.toBuffer()]);
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [key(account, false, true), key(mint, false, false)],
    data,
  });
}

const lenPrefixed = (s: string): Buffer => Buffer.concat([u32le(Buffer.byteLength(s)), Buffer.from(s)]);

/** Metaplex CreateMetadataAccountV3 (instruction 33). */
function createMetadataIx(args: {
  metadata: PublicKey; mint: PublicKey; mintAuthority: PublicKey; payer: PublicKey; updateAuthority: PublicKey;
  name: string; symbol: string; uri: string;
}) {
  const data = Buffer.concat([
    Buffer.from([33]),
    lenPrefixed(args.name), lenPrefixed(args.symbol), lenPrefixed(args.uri),
    Buffer.from([0, 0]), // seller fee basis points u16 = 0
    Buffer.from([0]),    // creators: none
    Buffer.from([0]),    // collection: none
    Buffer.from([0]),    // uses: none
    Buffer.from([1]),    // isMutable
    Buffer.from([0]),    // collection details: none
  ]);
  return new TransactionInstruction({
    programId: METADATA_PROGRAM_ID,
    keys: [
      key(args.metadata, false, true),
      key(args.mint, false, false),
      key(args.mintAuthority, true, false),
      key(args.payer, true, true),
      key(args.updateAuthority, false, false),
      key(SystemProgram.programId, false, false),
      key(new PublicKey("Sysvar1nstructions1111111111111111111111111"), false, false),
    ],
    data,
  });
}

export interface LaunchKeys {
  mint: Keypair;
  custody: Keypair;
  curve: Keypair;
}

export function freshLaunchKeys(): LaunchKeys {
  return { mint: Keypair.generate(), custody: Keypair.generate(), curve: Keypair.generate() };
}

/**
 * Full launch instruction set for CreateCurve. The mint suffix rule is
 * enforced HERE as well as in the UI: a mint that ends in neither LEAN nor
 * PQ throws before any instruction is built.
 */
export function buildCreateCurveIxs(args: {
  creator: PublicKey;
  keys: LaunchKeys;
  rent: { mint: number; token: number; curve: number; metadata: number };
  metadata?: { name: string; symbol: string; uri: string } | null;
}): TransactionInstruction[] {
  assertMintSuffix(args.keys.mint.publicKey); // hard refusal, dev rule
  const { creator, keys, rent } = args;
  const mint = keys.mint.publicKey;
  const custody = keys.custody.publicKey;
  const curve = keys.curve.publicKey;
  const [custodyAuthority, bump] = custodyPda(curve);
  const ixs: TransactionInstruction[] = [
    createAccountIx(creator, mint, rent.mint, MINT_LEN, TOKEN_PROGRAM_ID),
    initMintIx(mint, creator),
  ];
  if (args.metadata) {
    ixs.push(createMetadataIx({
      metadata: metadataPda(mint),
      mint,
      mintAuthority: creator,
      payer: creator,
      updateAuthority: creator,
      name: args.metadata.name,
      symbol: args.metadata.symbol,
      uri: args.metadata.uri,
    }));
  }
  ixs.push(
    createAccountIx(creator, custody, rent.token, TOKEN_ACCOUNT_LEN, TOKEN_PROGRAM_ID),
    initAccountIx(custody, mint, custodyAuthority),
    createAccountIx(creator, curve, rent.curve, CURVE_LEN, CURVE_PROGRAM_ID),
    new TransactionInstruction({
      programId: CURVE_PROGRAM_ID,
      keys: [
        key(curve, true, true),
        key(GLOBAL_ADDRESS, false, false),
        key(creator, true, false),
        key(mint, false, true),
        key(custody, false, true),
        key(custodyAuthority, false, true),
        key(SystemProgram.programId, false, false),
        key(TOKEN_PROGRAM_ID, false, false),
      ],
      data: Buffer.from([Op.CreateCurve, bump]),
    }),
  );
  return ixs;
}

export function buildInitPositionIxs(args: { user: PublicKey; curve: PublicKey; position: Keypair; rentLamports: number }) {
  return [
    createAccountIx(args.user, args.position.publicKey, args.rentLamports, POSITION_LEN, CURVE_PROGRAM_ID),
    new TransactionInstruction({
      programId: CURVE_PROGRAM_ID,
      keys: [
        key(args.position.publicKey, true, true),
        key(args.curve, false, false),
        key(args.user, false, false),
      ],
      data: Buffer.from([Op.InitPosition]),
    }),
  ];
}

/**
 * Buy: the program verifies payment from the curve account's own lamport
 * balance (balance >= floor + rs + solIn), so the SOL transfer to the curve
 * rides in the same transaction, ahead of the Buy instruction.
 */
export function buildBuyIxs(args: { user: PublicKey; curve: PublicKey; position: PublicKey; solIn: bigint; minTokens: bigint }) {
  return [
    SystemProgram.transfer({ fromPubkey: args.user, toPubkey: args.curve, lamports: Number(args.solIn) }),
    new TransactionInstruction({
      programId: CURVE_PROGRAM_ID,
      keys: [key(args.curve, false, true), key(args.position, false, true), key(args.user, true, true)],
      data: Buffer.concat([Buffer.from([Op.Buy]), u64le(args.solIn), u64le(args.minTokens)]),
    }),
  ];
}

export function buildSellIx(args: { user: PublicKey; curve: PublicKey; position: PublicKey; tokIn: bigint; minSol: bigint }) {
  return new TransactionInstruction({
    programId: CURVE_PROGRAM_ID,
    keys: [key(args.curve, false, true), key(args.position, false, true), key(args.user, true, true)],
    data: Buffer.concat([Buffer.from([Op.Sell]), u64le(args.tokIn), u64le(args.minSol)]),
  });
}

export function buildMigrateIx(args: { curve: PublicKey; crank: PublicKey }) {
  return new TransactionInstruction({
    programId: CURVE_PROGRAM_ID,
    keys: [key(args.curve, false, true), key(args.crank, true, false)],
    data: Buffer.from([Op.Migrate, 0]),
  });
}

/** Redeem a position into real SPL tokens after settlement. */
export function buildRedeemIx(args: {
  user: PublicKey; curve: PublicKey; position: PublicKey; mint: PublicKey; custody: PublicKey; amount: bigint;
}) {
  const [custodyAuthority] = custodyPda(args.curve);
  const holder = getAssociatedTokenAddressSync(args.mint, args.user, false, TOKEN_PROGRAM_ID, ATA_PROGRAM_ID);
  return new TransactionInstruction({
    programId: CURVE_PROGRAM_ID,
    keys: [
      key(args.curve, false, false),
      key(args.position, false, true),
      key(args.user, true, false),
      key(args.custody, false, true),
      key(custodyAuthority, false, false),
      key(holder, false, true),
      key(args.mint, false, false),
      key(TOKEN_PROGRAM_ID, false, false),
    ],
    data: Buffer.concat([Buffer.from([Op.Redeem]), u64le(args.amount)]),
  });
}

export { INSTRUCTIONS_SYSVAR };
