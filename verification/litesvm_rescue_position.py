"""Run rescue_position in a compiled program, in a local VM with made-up accounts. No RPC or real wallets.

Signature checks are off, so that the last case can act as the scheduler. This does not test the real scheduler,
the rollup, or how positions are opened.
"""
import argparse
import hashlib
import struct
from pathlib import Path

from solders.account import Account
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.transaction import Transaction
from solders.transaction_metadata import TransactionMetadata

PROGRAM = Pubkey.from_string("LnZGGLELewDTyeGU2QiyrB7sZ3VJ4P9QpMQW85NAqhz")
TOKEN = Pubkey.from_string("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")
ATA = Pubkey.from_string("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")
CRANK = Pubkey.from_string("Crank11111111111111111111111111111111111111")
EXPIRES, RESCUE_AT = 1_000_000, 1_000_060
POOL, SMALL, LARGE = 100_000_000_000, 7_000_001, 1_000_000_000
SALT = bytes([9] * 32)


def sighash(space, name):
    return hashlib.sha256(f"{space}:{name}".encode()).digest()[:8]


def pda(program, *seeds):
    return Pubkey.find_program_address([bytes(s) for s in seeds], program)


class World:
    """One market with two open positions of one user, and a stranger who tries things."""

    def __init__(self, elf):
        self.svm = LiteSVM().with_sigverify(False)
        self.svm.add_program_from_file(PROGRAM, elf)
        self.payer, self.stranger = Keypair(), Keypair()
        for key in (self.payer, self.stranger):
            assert isinstance(self.svm.airdrop(key.pubkey(), 10**10), TransactionMetadata)
        self.user, self.mint, self.oracle = (Pubkey.new_unique() for _ in range(3))
        self.config, config_bump = pda(PROGRAM, b"protocol_config")
        self.market, market_bump = pda(PROGRAM, b"market", struct.pack("<H", 1))
        self.positions, _ = pda(PROGRAM, b"user_positions", self.user)
        self.fee_authority, _ = pda(PROGRAM, b"fee_authority", self.market)
        self.pool, self.escrow, self.fees, self.wallet, self.thief = (
            self.token(owner, amount) for owner, amount in (
                (self.market, POOL), (self.positions, 5), (self.fee_authority, 0), (self.user, 0),
                (self.stranger.pubkey(), 0)))
        self.put(self.mint, TOKEN, struct.pack("<I32sQBBI32s", 0, bytes(32), POOL * 10, 6, 1, 0, bytes(32)))
        self.put(self.config, PROGRAM, sighash("account", "ProtocolConfig") + bytes(64) + bytes(self.mint) + bytes([config_bump]))
        self.put(self.market, PROGRAM, sighash("account", "Market") + struct.pack("<H", 1) + bytes(self.oracle) + bytes(32)
                 + (10**11).to_bytes(16, "little") + struct.pack("<QQIIBB", SMALL + LARGE, POOL, 2, 2, 0, market_bump))
        entries = b"".join(struct.pack("<HI32sIqIB", 1, nonce, SALT, amount, 10**8, EXPIRES, 0)
                           for nonce, amount in ((0, SMALL), (1, LARGE)))
        self.put(self.positions, PROGRAM, (sighash("account", "UserPositions") + struct.pack("<I", 2) + entries).ljust(452, b"\0"))
        self.at(RESCUE_AT)

    def put(self, key, owner, data):
        self.svm.set_account(key, Account(10**9, data, owner))

    def token(self, owner, amount, key=None):
        key = key or pda(ATA, owner, TOKEN, self.mint)[0]
        self.put(key, TOKEN, struct.pack("<32s32sQI32sBIQQI32s", bytes(self.mint), bytes(owner), amount,
                                         0, bytes(32), 1, 0, 0, 0, 0, bytes(32)))
        return key

    def at(self, now):
        clock = self.svm.get_clock()
        clock.unix_timestamp = now
        self.svm.set_clock(clock)

    def state(self):
        """Token balances, open collateral, active positions and the nonces still open."""
        amount = lambda key: struct.unpack_from("<Q", self.svm.get_account(key).data, 64)[0]
        collateral, _, active, _ = struct.unpack_from("<QQII", self.svm.get_account(self.market).data, 8 + 2 + 32 + 32 + 16)
        data = self.svm.get_account(self.positions).data
        count = struct.unpack_from("<I", data, 8)[0]
        nonces = sorted(struct.unpack_from("<I", data, 12 + 55 * i + 2)[0] for i in range(count))
        return [amount(k) for k in (self.pool, self.escrow, self.fees, self.wallet, self.thief)], collateral, active, nonces

    def send(self, name, args, metas):
        self.svm.expire_blockhash()
        tx = Transaction.new_with_payer([Instruction(PROGRAM, sighash("global", name) + args, metas)], self.payer.pubkey())
        tx.partial_sign([self.payer], self.svm.latest_blockhash())
        return self.svm.send_transaction(tx)

    def rescue(self, nonce, **swap):
        names = ("user", "config", "market", "positions", "pool", "escrow", "mint")
        writable = ("market", "positions", "pool", "escrow")
        metas = [AccountMeta(swap.get(n, getattr(self, n)), False, n in writable) for n in names]
        return self.send("rescue_position", struct.pack("<I", nonce), metas + [AccountMeta(TOKEN, False, False)])

    def settle(self, nonce):
        crank, _ = pda(CRANK, b"crank-executor", self.market)
        order = ((self.user, 0), (self.config, 0), (self.market, 1), (self.positions, 1), (self.pool, 1), (self.wallet, 1),
                 (self.escrow, 1), (self.fee_authority, 0), (self.fees, 1), (self.mint, 0), (self.oracle, 0), (TOKEN, 0))
        metas = [AccountMeta(key, False, bool(w)) for key, w in order] + [AccountMeta(crank, True, False)]
        return self.send("settle_position", struct.pack("<I", nonce) + SALT, metas)


def passed(result):
    assert isinstance(result, TransactionMetadata), result


def refused(result, reason):
    assert not isinstance(result, TransactionMetadata), "expected a refusal"
    logs = "\n".join(result.meta().logs())
    assert reason in logs, logs


def run(elf):
    w = World(elf)
    start = w.state()
    assert start == ([POOL, 5, 0, 0, 0], SMALL + LARGE, 2, [0, 1]), start

    w.at(RESCUE_AT - 1)
    refused(w.rescue(0), "RescueTooEarly")
    w.at(RESCUE_AT)
    refused(w.rescue(0, escrow=w.thief), "ConstraintTokenOwner")
    refused(w.rescue(0, escrow=w.wallet), "ConstraintTokenOwner")
    refused(w.rescue(0, pool=w.fees), "ConstraintTokenOwner")
    refused(w.rescue(0, escrow=w.token(w.positions, 0, Pubkey.new_unique())), "ConstraintAssociated")
    refused(w.rescue(0, user=w.stranger.pubkey()), "ConstraintSeeds")
    passed(w.rescue(7))
    assert w.state() == start, "a refused or unknown rescue changed something"

    passed(w.rescue(0))
    once = w.state()
    assert once == ([POOL - SMALL, 5 + SMALL, 0, 0, 0], LARGE, 1, [1]), once
    passed(w.rescue(0))
    passed(w.settle(0))
    assert w.state() == once, "a repeat changed something"

    # The scheduler can still refund the other one late, and a rescue after that does nothing.
    passed(w.settle(1))
    done = w.state()
    assert done == ([POOL - SMALL - LARGE, 5 + SMALL, 0, LARGE, 0], 0, 0, []), done
    passed(w.rescue(1))
    assert w.state() == done, "a rescue after a settlement changed something"

    # A payment that the pool cannot make must leave the position open.
    w = World(elf)
    w.token(w.market, SMALL - 1)
    before = w.state()
    refused(w.rescue(0), "insufficient funds")
    assert w.state() == before, "a failed rescue changed something"
    print("rescue_position: all cases passed for", hashlib.sha256(elf.read_bytes()).hexdigest())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--elf", required=True, type=Path)
    run(parser.parse_args().elf)
