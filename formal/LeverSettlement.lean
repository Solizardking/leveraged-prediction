import Lean

namespace LeverSettlement

/-- One fixed (UserPositions PDA, market ID, nonce). The Rust handler's
    salt comparison guards tries against a different scheduled task. -/
inductive State where
  | pending
  | closed (credits : Nat)

inductive Outcome where
  | settled
  | refunded

inductive Route where
  | direct
  | escrow

/-- Inputs abstract oracle/pricing checks and the transaction outcome. A
    failed CPI or later rollback is represented by abort, not a commit. -/
inductive Attempt where
  | notReady
  | wrongSalt
  | abort
  | commit (outcome : Outcome) (route : Route) (amount : Nat)

def State.credits : State → Nat
  | .pending => 0
  | .closed count => count

def step : State → Attempt → State
  | .pending, .commit _ _ amount => .closed (if amount = 0 then 0 else 1)
  | state, _ => state

def run (state : State) (attempts : List Attempt) : State :=
  match attempts with
  | [] => state
  | a :: rest => run (step state a) rest

theorem terminal_absorbs_retries (n : Nat) (a : Attempt) :
    step (.closed n) a = .closed n := by
  cases a <;> rfl

theorem terminal_absorbs_all_retries (n : Nat) (attempts : List Attempt) :
    run (.closed n) attempts = .closed n := by
  induction attempts with
  | nil => rfl
  | cons a rest ih => simpa only [run, terminal_absorbs_retries] using ih

theorem step_preserves_bound (state : State) (a : Attempt)
    (h : state.credits ≤ 1) : (step state a).credits ≤ 1 := by
  cases state with
  | closed n => simpa only [terminal_absorbs_retries] using h
  | pending =>
    cases a with
    | notReady => decide
    | wrongSalt => decide
    | abort => decide
    | commit kind route amount =>
      by_cases hz : amount = 0 <;> simp [step, State.credits, hz]

theorem run_preserves_bound (attempts : List Attempt) (state : State)
    (h : state.credits ≤ 1) : (run state attempts).credits ≤ 1 := by
  induction attempts generalizing state with
  | nil => exact h
  | cons a rest ih => exact ih (step state a) (step_preserves_bound state a h)

theorem at_most_one_credit (attempts : List Attempt) :
    (run .pending attempts).credits ≤ 1 :=
  run_preserves_bound attempts .pending (by decide)

/-- A successful settlement (even a loss with zero payout) leaves a refund
    attempt with no effect, and the same holds with the order reversed. -/
theorem settle_then_refund (a b : Nat) (r₁ r₂ : Route) :
    step (step .pending (.commit .settled r₁ a)) (.commit .refunded r₂ b) =
      step .pending (.commit .settled r₁ a) := by
  rfl

theorem refund_then_settle (a b : Nat) (r₁ r₂ : Route) :
    step (step .pending (.commit .refunded r₁ a)) (.commit .settled r₂ b) =
      step .pending (.commit .refunded r₁ a) := by
  rfl

example : (run .pending [.notReady, .wrongSalt, .abort,
    .commit .settled .escrow 7, .commit .refunded .direct 3]).credits = 1 := by decide

example : (run .pending [.commit .settled .direct 0,
    .commit .refunded .escrow 3]).credits = 0 := by decide

#print axioms at_most_one_credit
#print axioms terminal_absorbs_all_retries
#print axioms settle_then_refund
#print axioms refund_then_settle

end LeverSettlement
