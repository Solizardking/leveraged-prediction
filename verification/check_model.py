"""Independent fixed-parameter settlement specification; integer base units."""
from itertools import product
import unittest


def settlement(c, entry, exit_price, up):
    if not 1_000_000 <= c <= 1_000_000_000:
        raise ValueError('collateral outside protocol range')
    if not (0 < entry <= 2**63 - 1 and 0 < exit_price <= 2**63 - 1):
        raise ValueError('price outside positive i64 range')
    favorable = (exit_price >= entry) if up else (exit_price <= entry)
    magnitude = c * 1000 * abs(exit_price - entry) // entry
    gross = min(magnitude, 5 * c) if favorable else 0
    loss = 0 if favorable else min(magnitude, c)
    fee = gross // 10
    protocol = fee // 5
    return (c - loss + gross - fee, protocol, fee - protocol, gross, loss)


def rust_reference(c, entry, exit_price, up):
    # Separately express the signed truncation used by the Rust implementation.
    n = c * 1000 * (exit_price - entry) * (1 if up else -1)
    raw = (abs(n) // entry) * (-1 if n < 0 else 1)
    if raw < 0:
        loss = min(-raw, c)
        return (c - loss, 0, 0, 0, loss)
    gross = min(raw, c * 5)
    fee = gross * 1000 // 10000
    protocol = fee * 2000 // 10000
    return (c + gross - fee, protocol, fee - protocol, gross, 0)


class ModelTests(unittest.TestCase):
    def test_grid(self):
        count = 0
        for c, entry, offset, up in product(
            (1_000_000, 1_000_001, 999_999_999, 1_000_000_000),
            (1, 100, 100_000, 100_000_000, 2**63 - 1),
            range(-1000, 1001), (False, True),
        ):
            exit_price = entry + offset
            if not 0 < exit_price <= 2**63 - 1:
                continue
            result = settlement(c, entry, exit_price, up)
            self.assertEqual(result, rust_reference(c, entry, exit_price, up))
            payout, protocol, lp, gross, loss = result
            self.assertTrue(0 <= payout <= 6 * c)
            self.assertTrue(0 <= gross <= 5 * c and 0 <= loss <= c)
            self.assertEqual(gross * loss, 0)
            self.assertEqual(protocol + lp, gross // 10)
            self.assertEqual(payout + protocol + lp + loss, c + gross)
            count += 1
        print(f'{count} deterministic model/reference comparisons')

    def test_known_values(self):
        self.assertEqual(settlement(1_000_000, 100_000, 101_000, True),
                         (5_500_000, 100_000, 400_000, 5_000_000, 0))
        self.assertEqual(settlement(1_000_001, 100_000_000, 99_999_999, True),
                         (999_991, 0, 0, 0, 10))
        self.assertEqual(settlement(1_000_000, 100_000, 100_000, False),
                         (1_000_000, 0, 0, 0, 0))

    def test_invalid_inputs(self):
        for c, entry, exit_price in ((0, 1, 1), (1_000_000, 0, 1),
                                      (1_000_000, 1, 2**63), (1_000_000_001, 1, 1)):
            with self.assertRaises(ValueError):
                settlement(c, entry, exit_price, True)


if __name__ == '__main__':
    unittest.main()
