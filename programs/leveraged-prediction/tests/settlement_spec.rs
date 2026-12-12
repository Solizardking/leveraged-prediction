use leveraged_prediction::{
    math::{calculate_settlement, SettlementAmounts},
    state::Direction,
    LEVERAGE, MAX_GROSS_PROFIT_MULTIPLIER, MAX_POSITION_COLLATERAL, MIN_POSITION_COLLATERAL,
    PROFIT_FEE_BPS, PROTOCOL_FEE_SHARE_BPS,
};

// Independent fixed-rate specification: unsigned magnitude plus direction,
// with widened arithmetic and literal protocol fee denominators.
fn model(c: u64, entry: i64, exit: i64, up: bool) -> SettlementAmounts {
    let favorable = if up { exit >= entry } else { exit <= entry };
    let magnitude = u128::from(c) * 1000 * u128::from(entry.abs_diff(exit)) / (entry as u128);
    let gross = if favorable {
        magnitude.min(5 * u128::from(c)) as u64
    } else {
        0
    };
    let loss = if favorable {
        0
    } else {
        magnitude.min(u128::from(c)) as u64
    };
    let fee = gross / 10;
    let protocol = fee / 5;
    SettlementAmounts {
        user_payout: c - loss + gross - fee,
        protocol_fee: protocol,
        lp_fee: fee - protocol,
        gross_profit: gross,
        loss,
    }
}

#[test]
fn fixed_protocol_constants_match_specification() {
    assert_eq!(LEVERAGE, 1000);
    assert_eq!(MAX_GROSS_PROFIT_MULTIPLIER, 5);
    assert_eq!(MIN_POSITION_COLLATERAL, 1_000_000);
    assert_eq!(MAX_POSITION_COLLATERAL, 1_000_000_000);
    assert_eq!(PROFIT_FEE_BPS, 1000);
    assert_eq!(PROTOCOL_FEE_SHARE_BPS, 2000);
}

#[test]
fn production_settlement_matches_independent_model() {
    let mut count = 0;
    for c in [1_000_000_u64, 1_000_001, 999_999_999, 1_000_000_000] {
        for entry in [1_i64, 100, 100_000, 100_000_000, i64::MAX] {
            for offset in -1000_i64..=1000 {
                let Some(exit) = entry.checked_add(offset).filter(|p| *p > 0) else {
                    continue;
                };
                for up in [false, true] {
                    let direction = if up { Direction::Up } else { Direction::Down };
                    let actual = calculate_settlement(
                        c,
                        entry,
                        exit,
                        direction,
                        LEVERAGE,
                        PROFIT_FEE_BPS,
                        PROTOCOL_FEE_SHARE_BPS,
                    )
                    .expect("valid protocol-domain settlement");
                    assert_eq!(
                        actual,
                        model(c, entry, exit, up),
                        "c={c}, entry={entry}, exit={exit}, up={up}"
                    );
                    assert!(actual.user_payout <= 6 * c);
                    assert!(actual.gross_profit <= 5 * c);
                    assert!(actual.loss <= c);
                    assert!(actual.loss == 0 || actual.gross_profit == 0);
                    assert_eq!(
                        actual.protocol_fee + actual.lp_fee,
                        actual.gross_profit / 10
                    );
                    assert_eq!(
                        actual.user_payout + actual.protocol_fee + actual.lp_fee + actual.loss,
                        c + actual.gross_profit
                    );
                    count += 1;
                }
            }
        }
    }
    assert_eq!(count, 56_832);
}
