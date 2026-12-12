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

end LeveragedPrediction
