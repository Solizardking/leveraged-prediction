"""Local SBF account initialization smoke test. No RPC or real wallets."""
import argparse
import hashlib
import json
from pathlib import Path

from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.system_program import ID as SYSTEM_PROGRAM
from solders.transaction import Transaction
from solders.transaction_metadata import TransactionMetadata

PROGRAM = Pubkey.from_string("LnZGGLELewDTyeGU2QiyrB7sZ3VJ4P9QpMQW85NAqhz")
CASES = (
    ("initialize_user_positions", b"user_positions", "UserPositions", 452),
    ("initialize_user_liquidity", b"user_liquidity", "UserLiquidity", 348),
)


def discriminator(namespace, name):
    return hashlib.sha256(f"{namespace}:{name}".encode()).digest()[:8]


def require_success(result):
    if not isinstance(result, TransactionMetadata):
        raise RuntimeError(f"Local transaction failed: {result}")


def run(elf):
    binary = elf.read_bytes()
    if binary[:4] != b"\x7fELF":
        raise ValueError("Expected a locally built SBF ELF")
    svm = LiteSVM()
    svm.add_program_from_file(PROGRAM, elf)
    payer = Keypair()
    require_success(svm.airdrop(payer.pubkey(), 10_000_000_000))
    observations = []
    for instruction_name, seed, account_name, size in CASES:
        address, _ = Pubkey.find_program_address([seed, bytes(payer.pubkey())], PROGRAM)
        ix = Instruction(
            PROGRAM,
            discriminator("global", instruction_name),
            [
                AccountMeta(payer.pubkey(), True, True),
                AccountMeta(address, False, True),
                AccountMeta(SYSTEM_PROGRAM, False, False),
            ],
        )
        assert svm.get_account(address) is None
        for attempt in range(2):
            svm.expire_blockhash()
            tx = Transaction.new_signed_with_payer(
                [ix], payer.pubkey(), [payer], svm.latest_blockhash()
            )
            require_success(svm.send_transaction(tx))
            account = svm.get_account(address)
            assert account is not None
            assert account.owner == PROGRAM and not account.executable
            assert len(account.data) == size
            assert account.data[:8] == discriminator("account", account_name)
            assert account.data[8:] == bytes(size - 8), "expected empty state"
            assert account.lamports >= svm.minimum_balance_for_rent_exemption(size)
            if attempt == 0:
                first = account
            else:
                assert account.data == first.data and account.lamports == first.lamports
        observations.append({"instruction": instruction_name, "bytes": size,
                             "initialized": True, "repeat_preserved": True})
    return {"schema": "local-account-smoke-v1",
            "elf_sha256": hashlib.sha256(binary).hexdigest(),
            "scope": "local account initialization only",
            "observations": observations}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--elf", required=True, type=Path)
    args = parser.parse_args()
    print(json.dumps(run(args.elf), indent=2))
