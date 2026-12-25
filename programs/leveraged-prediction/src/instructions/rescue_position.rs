use super::*;

/// Refunds a position that its scheduler never closed.
///
/// Anyone can call this. By this time `settle_position` could only refund the position too, so a
/// rescue never changes an outcome. The collateral goes to the user's own payout escrow, never to
/// an account the caller picks, and only the user can claim it from there.
pub fn handler(ctx: Context<RescuePosition>, nonce: u32) -> Result<()> {
    let Some(position_index) = ctx
        .accounts
        .user_positions
        .position_index(ctx.accounts.market.market_id, nonce)
    else {
        msg!("position already processed or unknown; no-op");
        return Ok(());
    };
    let position = ctx.accounts.user_positions.positions[position_index];
    require_rescue_time(position.expires_at, Clock::get()?.unix_timestamp)?;
    let collateral = u64::from(position.collateral);

    market_transfer(
        &ctx.accounts.market,
        ctx.accounts.pool_token_account.to_account_info(),
        ctx.accounts.payout_escrow_token_account.to_account_info(),
        ctx.accounts.token_program.to_account_info(),
        collateral,
    )?;
    ctx.accounts
        .user_positions
        .positions
        .swap_remove(position_index);
    ctx.accounts.market.open_collateral = ctx
        .accounts
        .market
        .open_collateral
        .checked_sub(collateral)
        .ok_or(ErrorCode::MathOverflow)?;
    ctx.accounts.market.active_positions = ctx
        .accounts
        .market
        .active_positions
        .checked_sub(1)
        .ok_or(ErrorCode::MathOverflow)?;
    emit!(PositionClosed {
        market_id: ctx.accounts.market.market_id,
        position_id: nonce,
        outcome: PositionOutcome::Refunded,
        payout_amount: collateral,
        lp_fee_amount: 0,
        platform_fee_amount: 0,
    });
    Ok(())
}

fn require_rescue_time(expires_at: u32, now: i64) -> Result<()> {
    let rescue_at = i64::from(expires_at)
        .checked_add(RESCUE_DELAY_SECONDS)
        .ok_or(ErrorCode::MathOverflow)?;
    require!(now >= rescue_at, ErrorCode::RescueTooEarly);
    Ok(())
}

#[derive(Accounts)]
pub struct RescuePosition<'info> {
    /// CHECK: Only names whose position to refund. Bound through the UserPositions PDA.
    pub user: UncheckedAccount<'info>,
    #[account(seeds = [CONFIG_SEED], bump = protocol_config.bump, has_one = collateral_mint)]
    pub protocol_config: Box<Account<'info, ProtocolConfig>>,
    #[account(mut, seeds = [MARKET_SEED, &market.market_id.to_le_bytes()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, seeds = [USER_POSITIONS_SEED, user.key().as_ref()], bump)]
    pub user_positions: Box<Account<'info, UserPositions>>,
    #[account(mut, associated_token::mint = collateral_mint, associated_token::authority = market)]
    pub pool_token_account: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = collateral_mint, associated_token::authority = user_positions)]
    pub payout_escrow_token_account: Box<Account<'info, TokenAccount>>,
    pub collateral_mint: Box<Account<'info, Mint>>,
    pub token_program: Program<'info, Token>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rescue_opens_exactly_at_the_deadline() {
        assert!(require_rescue_time(100, 100 + RESCUE_DELAY_SECONDS - 1).is_err());
        assert!(require_rescue_time(100, 100 + RESCUE_DELAY_SECONDS).is_ok());
        assert!(require_rescue_time(u32::MAX, i64::from(u32::MAX)).is_err());
    }

    #[test]
    fn rescue_waits_until_settlement_could_only_refund_and_the_scheduler_is_done() {
        const { assert!(RESCUE_DELAY_SECONDS > SETTLEMENT_BUFFER_SECONDS) };
        const {
            assert!(
                (POSITION_DURATION_SECONDS + RESCUE_DELAY_SECONDS) * 1_000
                    > SETTLEMENT_TASK_ITERATIONS * SETTLEMENT_TASK_INTERVAL_MILLIS
            )
        };
    }
}
