import Lean

/- Pure natural-number settlement specification for the fixed protocol rates.
   Magnitude is the absolute, truncated price-derived P&L.
   This file models arithmetic only, not custody or executable refinement. -/
namespace LeveragedPrediction

def magnitude (c entry exitPrice : Nat) : Nat :=
  c * 1000 * (max entry exitPrice - min entry exitPrice) / entry

def gross (c m : Nat) : Bool → Nat
  | true => min m (5 * c)
  | false => 0

def loss (c m : Nat) : Bool → Nat
  | true => 0
  | false => min m c

def fee (c m : Nat) (favorable : Bool) : Nat :=
  gross c m favorable / 10

def protocolFee (c m : Nat) (favorable : Bool) : Nat :=
  fee c m favorable / 5

def lpFee (c m : Nat) (favorable : Bool) : Nat :=
  fee c m favorable - protocolFee c m favorable

def payout (c m : Nat) (favorable : Bool) : Nat :=
  c - loss c m favorable + gross c m favorable - fee c m favorable

theorem gross_bound (c m : Nat) (f : Bool) : gross c m f ≤ 5 * c := by
  cases f
  · exact Nat.zero_le _
  · exact Nat.min_le_right _ _

theorem loss_bound (c m : Nat) (f : Bool) : loss c m f ≤ c := by
  cases f
  · exact Nat.min_le_right _ _
  · exact Nat.zero_le _

theorem exclusive_profit_loss (c m : Nat) (f : Bool) :
    gross c m f * loss c m f = 0 := by
  cases f <;> simp [gross, loss]

theorem fee_bound (c m : Nat) (f : Bool) : fee c m f ≤ gross c m f := by
  unfold fee
  omega

theorem protocol_fee_bound (c m : Nat) (f : Bool) :
    protocolFee c m f ≤ fee c m f := by
  unfold protocolFee
  omega

theorem fee_partition (c m : Nat) (f : Bool) :
    protocolFee c m f + lpFee c m f = fee c m f := by
  have h := protocol_fee_bound c m f
  unfold lpFee
  omega

theorem accounting (c m : Nat) (f : Bool) :
    payout c m f + protocolFee c m f + lpFee c m f + loss c m f =
      c + gross c m f := by
  have hl := loss_bound c m f
  have hf := fee_bound c m f
  have hp := fee_partition c m f
  unfold payout
  omega

theorem payout_bound (c m : Nat) (f : Bool) : payout c m f ≤ 6 * c := by
  have hg := gross_bound c m f
  unfold payout
  omega

theorem profit_fee_floor (c m : Nat) (f : Bool) :
    10 * fee c m f ≤ gross c m f ∧
      gross c m f < 10 * (fee c m f + 1) := by
  unfold fee
  omega

theorem protocol_fee_floor (c m : Nat) (f : Bool) :
    5 * protocolFee c m f ≤ fee c m f ∧
      fee c m f < 5 * (protocolFee c m f + 1) := by
  unfold protocolFee
  omega

theorem break_even (c : Nat) (f : Bool) : payout c 0 f = c := by
  cases f <;> simp [payout, gross, loss, fee]

#print axioms gross_bound
#print axioms loss_bound
#print axioms exclusive_profit_loss
#print axioms fee_bound
#print axioms protocol_fee_bound
#print axioms fee_partition
#print axioms accounting
#print axioms payout_bound
#print axioms profit_fee_floor
#print axioms protocol_fee_floor
#print axioms break_even

/- Abstract reserve accounting. Assets are pool balances including locked
   collateral; obligations cover principal and the maximum gross profit.
   The safety reserve is fixed across each modeled transition. -/
def reserve (openCollateral : Nat) : Nat := 6 * openCollateral

def backed (assets openCollateral safety : Nat) : Prop :=
  reserve openCollateral + safety ≤ assets

theorem opening_preserves_backing (assets outstanding c safety : Nat)
    (h : outstanding + 5 * (outstanding + c) + safety ≤ assets) :
    backed (assets + c) (outstanding + c) safety := by
  unfold backed reserve
  omega

theorem settlement_outflow_bound (c m : Nat) (f : Bool) :
    payout c m f + protocolFee c m f ≤ reserve c := by
  have ha := accounting c m f
  have hg := gross_bound c m f
  unfold reserve
  omega

theorem settlement_preserves_backing (assets outstanding c m safety : Nat)
    (f : Bool) (hc : c ≤ outstanding)
    (h : backed assets outstanding safety) :
    backed (assets - (payout c m f + protocolFee c m f))
      (outstanding - c) safety := by
  have hb := settlement_outflow_bound c m f
  unfold backed reserve at *
  omega

theorem refund_preserves_backing (assets outstanding c safety : Nat)
    (hc : c ≤ outstanding) (h : backed assets outstanding safety) :
    backed (assets - c) (outstanding - c) safety := by
  unfold backed reserve at *
  omega

theorem deposit_preserves_backing (assets outstanding safety amount : Nat)
    (h : backed assets outstanding safety) :
    backed (assets + amount) outstanding safety := by
  unfold backed at *
  omega

theorem withdrawal_preserves_backing (assets outstanding safety amount : Nat)
    (h : reserve outstanding + safety + amount ≤ assets) :
    backed (assets - amount) outstanding safety := by
  unfold backed
  omega

#print axioms opening_preserves_backing
#print axioms settlement_outflow_bound
#print axioms settlement_preserves_backing
#print axioms refund_preserves_backing
#print axioms deposit_preserves_backing
#print axioms withdrawal_preserves_backing

/- Abstract oracle and lifecycle predicates. Identity and verification flags
   represent trusted validation results, not verified cryptography. -/
def oracleReady (identity full posted : Bool) (now published price conf : Nat) : Prop :=
  identity = true ∧ full = true ∧ posted = true ∧
  published ≤ now ∧ now ≤ published + 2 ∧ 0 < price ∧ conf * 10000 ≤ price

def settlementReady (expires now published : Nat) : Prop :=
  expires ≤ now ∧ now < expires + 10 ∧ expires ≤ published ∧ published < expires + 10

theorem oracle_freshness (i f p : Bool) (now published price conf : Nat)
    (h : oracleReady i f p now published price conf) : now - published ≤ 2 := by
  unfold oracleReady at h
  omega

theorem oracle_not_future (i f p : Bool) (now published price conf : Nat)
    (h : oracleReady i f p now published price conf) : published ≤ now := by
  exact h.2.2.2.1

theorem oracle_confidence_bound (i f p : Bool) (now published price conf : Nat)
    (h : oracleReady i f p now published price conf) : conf * 10000 ≤ price := by
  exact h.2.2.2.2.2.2

theorem settle_sample_in_window (expires now published : Nat)
    (h : settlementReady expires now published) :
    expires ≤ published ∧ published < expires + 10 := by
  exact h.2.2

theorem refund_excludes_settlement (expires now published : Nat)
    (h : expires + 10 ≤ now) : ¬ settlementReady expires now published := by
  intro hs
  unfold settlementReady at hs
  omega

/- A successful terminal transition consumes the abstract open-position flag.
   The effect flag is not a token transfer; correspondence remains separate. -/
def terminalStep (active authorized : Bool) : Bool × Bool :=
  if active && authorized then (false, true) else (active, false)

theorem terminal_no_double_effect (authorized : Bool) :
    terminalStep (terminalStep true true).1 authorized = (false, false) := by
  cases authorized <;> rfl

#print axioms oracle_freshness
#print axioms oracle_not_future
#print axioms oracle_confidence_bound
#print axioms settle_sample_in_window
#print axioms refund_excludes_settlement
#print axioms terminal_no_double_effect

end LeveragedPrediction
