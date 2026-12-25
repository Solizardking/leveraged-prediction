/-! A synthetic ledger for one Lever market, written by hand from the Rust source.

Every theorem here is about this model only. It has no oracle, clock, signer, token program, rollup or scheduler:
a call says which position it closes and how far the price moved, and the model takes its word for it. -/

namespace LeverLedger

/-! ## Settlement arithmetic -/

/-- What a position gains or loses before any cap: collateral × 1000 × |exit − entry| ÷ entry, rounded down. -/
def magnitude (c entry exit : Nat) : Nat := c * 1000 * (max entry exit - min entry exit) / entry

def gross (c m : Nat) (won : Bool) : Nat := if won then min m (5 * c) else 0
def loss (c m : Nat) (won : Bool) : Nat := if won then 0 else min m c
def fee (c m : Nat) (won : Bool) : Nat := gross c m won / 10
def protocolFee (c m : Nat) (won : Bool) : Nat := fee c m won / 5
def payout (c m : Nat) (won : Bool) : Nat := c - loss c m won + gross c m won - fee c m won

/-- `calculate_settlement` as `math.rs` writes it, with signed division that rounds toward zero.
    Gives the payout and the protocol fee. Copied by hand, and without the checked-arithmetic errors. -/
def signedSettlement (c entry exit : Nat) (up : Bool) : Int × Int :=
  let directed : Int := if up then (exit : Int) - entry else (entry : Int) - exit
  let raw : Int := ((c : Int) * 1000 * directed).tdiv entry
  if 0 ≤ raw then
    let gross := min raw (5 * c)
    let fee := gross * 1000 / 10000
    (c + gross - fee, fee * 2000 / 10000)
  else (c - min (raw.natAbs : Int) c, 0)

/-! ## The ledger -/

structure Position where
  nonce : Nat
  collateral : Nat

structure Ledger where
  /-- The market's token account. -/
  pool : Nat
  /-- The protocol fee account. -/
  fees : Nat
  /-- Everything that left the pool for a user, an escrow or a liquidity provider. -/
  paid : Nat
  /-- Everything that ever came in. -/
  inflow : Nat
  next : Nat
  positions : List Position
  /-- How often each nonce was paid out or refunded. -/
  closings : Nat → Nat

def empty : Ledger := ⟨0, 0, 0, 0, 0, [], fun _ => 0⟩

def total : List Position → Nat
  | [] => 0
  | p :: ps => p.collateral + total ps

def held (n : Nat) : List Position → Nat
  | [] => 0
  | p :: ps => (if n = p.nonce then 1 else 0) + held n ps

/-- The first position with this nonce, and the others. -/
def take (n : Nat) : List Position → Option (Position × List Position)
  | [] => none
  | p :: ps =>
    if n = p.nonce then some (p, ps)
    else match take n ps with
      | none => none
      | some (q, rest) => some (q, p :: rest)

inductive Call where
  | openPosition (collateral : Nat)
  | settle (nonce magnitude : Nat) (won : Bool)
  | refund (nonce : Nat)
  | deposit (amount : Nat)
  | withdraw (amount : Nat)

/-- Pay and remove one position. An unknown nonce does nothing, and a payment the pool cannot make changes nothing. -/
def close (l : Ledger) (n : Nat) (toUser toFees : Nat → Nat) : Ledger :=
  match take n l.positions with
  | none => l
  | some (p, rest) =>
    if toUser p.collateral + toFees p.collateral ≤ l.pool then
      { l with
        pool := l.pool - (toUser p.collateral + toFees p.collateral)
        fees := l.fees + toFees p.collateral
        paid := l.paid + toUser p.collateral
        positions := rest
        closings := fun k => (if k = n then 1 else 0) + l.closings k }
    else l

/-- The check in `require_post_open_solvency`, with its 10% buffer. -/
def Admitted (pool outstanding c : Nat) : Prop := outstanding + 5 * (outstanding + c) + pool / 10 ≤ pool

instance (a b c : Nat) : Decidable (Admitted a b c) := inferInstanceAs (Decidable (_ ≤ _))

/-- It lets through more than the program does: no size limits, position caps, share accounting or close-only mode. -/
def step (l : Ledger) : Call → Ledger
  | .openPosition c =>
    if Admitted l.pool (total l.positions) c then
      { l with pool := l.pool + c, inflow := l.inflow + c, next := l.next + 1, positions := ⟨l.next, c⟩ :: l.positions }
    else l
  | .settle n m won => close l n (payout · m won) (protocolFee · m won)
  | .refund n => close l n id (fun _ => 0)
  | .deposit a => { l with pool := l.pool + a, inflow := l.inflow + a }
  | .withdraw a =>
    if l.positions.length = 0 ∧ a ≤ l.pool then { l with pool := l.pool - a, paid := l.paid + a } else l

def run (calls : List Call) : Ledger := calls.foldl step empty

/-! ## What always holds -/

structure Good (l : Ledger) : Prop where
  conserved : l.pool + l.fees + l.paid = l.inflow
  backed : 6 * total l.positions ≤ l.pool
  once : ∀ k, held k l.positions + l.closings k ≤ 1
  fresh : ∀ k, l.next ≤ k → held k l.positions + l.closings k = 0

theorem div_up (c d e : Nat) : ((c : Int) * 1000 * (d : Int)).tdiv e = ((c * 1000 * d / e : Nat) : Int) := by
  rw [Int.ofNat_tdiv]
  simp only [Int.natCast_mul]
  rfl

theorem div_down (c d e : Nat) : ((c : Int) * 1000 * -(d : Int)).tdiv e = -((c * 1000 * d / e : Nat) : Int) := by
  rw [Int.mul_neg, Int.neg_tdiv, div_up]

theorem take_some {n : Nat} {ps rest : List Position} {p : Position} (h : take n ps = some (p, rest)) :
    total ps = p.collateral + total rest ∧ ∀ k, held k ps = (if k = n then 1 else 0) + held k rest := by
  induction ps generalizing p rest with
  | nil => simp [take] at h
  | cons q qs ih =>
    unfold take at h
    split at h
    · rename_i same
      simp only [Option.some.injEq, Prod.mk.injEq] at h
      obtain ⟨rfl, rfl⟩ := h
      subst same
      exact ⟨rfl, fun _ => rfl⟩
    · split at h
      · simp at h
      · rename_i r others found
        simp only [Option.some.injEq, Prod.mk.injEq] at h
        obtain ⟨rfl, rfl⟩ := h
        have ⟨sum, count⟩ := ih found
        refine ⟨by simp only [total]; omega, fun k => ?_⟩
        have := count k
        simp only [held]
        omega

theorem take_none {n : Nat} {ps : List Position} (h : held n ps = 0) : take n ps = none := by
  induction ps with
  | nil => rfl
  | cons q qs ih =>
    unfold held at h
    unfold take
    split at h
    · omega
    · rename_i other
      simp [other, ih (by omega)]

theorem outflow_bound (c m : Nat) (won : Bool) : payout c m won + protocolFee c m won ≤ 6 * c := by
  cases won <;> simp only [payout, protocolFee, fee, gross, loss] <;> simp <;> omega

theorem close_good {l : Ledger} (g : Good l) (n : Nat) (u f : Nat → Nat) (bound : ∀ c, u c + f c ≤ 6 * c) :
    Good (close l n u f) := by
  unfold close
  split
  · exact g
  · rename_i p rest found
    have ⟨sum, count⟩ := take_some found
    have := bound p.collateral
    have := g.backed
    have := g.conserved
    split
    · refine ⟨by simp only; omega, by simp only; omega, fun k => ?_, fun k late => ?_⟩
      · have := g.once k; have := count k; simp only; omega
      · have := g.fresh k late; have := count k; simp only; omega
    · exact g

theorem step_good {l : Ledger} (g : Good l) (call : Call) : Good (step l call) := by
  have hc := g.conserved
  have hb := g.backed
  cases call with
  | openPosition c =>
    simp only [step]
    split
    · rename_i ok
      unfold Admitted at ok
      refine ⟨by simp only; omega, by simp only [total]; omega, fun k => ?_, fun k late => ?_⟩
      · simp only [held]
        split
        · rename_i same; have := g.fresh k (by omega); omega
        · have := g.once k; omega
      · simp only at late
        simp only [held]
        have := g.fresh k (by omega)
        split <;> omega
    · exact g
  | settle n m won => exact close_good g n _ _ (fun c => outflow_bound c m won)
  | refund n => exact close_good g n _ _ (fun c => by show c + 0 ≤ 6 * c; omega)
  | deposit a => exact ⟨by simp only [step]; omega, by simp only [step]; omega, g.once, g.fresh⟩
  | withdraw a =>
    simp only [step]
    split
    · rename_i ok
      have none : l.positions = [] := List.eq_nil_of_length_eq_zero ok.1
      exact ⟨by simp only; omega, by simp [none, total], g.once, g.fresh⟩
    · exact g

theorem run_good (calls : List Call) : Good (run calls) := by
  have all : ∀ (cs : List Call) (l : Ledger), Good l → Good (cs.foldl step l) := by
    intro cs
    induction cs with
    | nil => exact fun _ g => g
    | cons c cs ih => exact fun l g => ih _ (step_good g c)
  exact all calls empty ⟨rfl, by simp [empty, total], by simp [empty, held], by simp [empty, held]⟩

end LeverLedger

open LeverLedger

/-! ## The claims. Each is about every sequence of calls, in any order, starting from an empty market. -/

/-- No unit is created or lost. -/
theorem value_is_conserved (calls : List Call) :
    (run calls).pool + (run calls).fees + (run calls).paid = (run calls).inflow := (run_good calls).conserved

/-- The pool holds six times the open collateral: the collateral itself and the largest possible profit. -/
theorem open_positions_stay_backed (calls : List Call) :
    6 * total (run calls).positions ≤ (run calls).pool := (run_good calls).backed

/-- So the pool can always pay the next settlement or refund, whatever the price did. -/
theorem a_payment_never_lacks_funds (calls : List Call) (n m : Nat) (won : Bool) (p : Position) (rest : List Position)
    (h : take n (run calls).positions = some (p, rest)) :
    payout p.collateral m won + protocolFee p.collateral m won ≤ (run calls).pool ∧ p.collateral ≤ (run calls).pool := by
  have := (take_some h).1
  have := (run_good calls).backed
  have := outflow_bound p.collateral m won
  omega

/-- A position is paid out or refunded at most once. This does not say that it ever is. -/
theorem a_position_closes_at_most_once (calls : List Call) (n : Nat) : (run calls).closings n ≤ 1 := by
  have := (run_good calls).once n
  omega

/-- When a settlement of an open position arrives, it pays the exact amounts and is counted. Without this, the theorem
    above would also hold for a ledger that never counts. -/
theorem a_settlement_pays_and_is_counted (calls : List Call) (n m : Nat) (won : Bool) (p : Position) (rest : List Position)
    (h : take n (run calls).positions = some (p, rest)) :
    let after := step (run calls) (.settle n m won)
    after.closings n = 1 ∧ held n after.positions = 0 ∧ after.paid = (run calls).paid + payout p.collateral m won ∧
      after.fees = (run calls).fees + protocolFee p.collateral m won := by
  have funds := (a_payment_never_lacks_funds calls n m won p rest h).1
  have count := (take_some h).2 n
  have := (run_good calls).once n
  simp only [reduceIte] at count
  simp only [step, close, h, funds, reduceIte, and_true]
  omega

/-- An open position can always be refunded, whatever happened before. In the program the scheduler can do this, and after
    a delay anyone can, with `rescue_position`. This does not say that somebody will. -/
theorem an_open_position_can_always_be_refunded (calls : List Call) (n : Nat) (p : Position) (rest : List Position)
    (h : take n (run calls).positions = some (p, rest)) :
    let after := step (run calls) (.refund n)
    after.closings n = 1 ∧ held n after.positions = 0 ∧ after.paid = (run calls).paid + p.collateral ∧
      after.fees = (run calls).fees := by
  have funds : id p.collateral + 0 ≤ (run calls).pool := (a_payment_never_lacks_funds calls n 0 true p rest h).2
  have count := (take_some h).2 n
  have := (run_good calls).once n
  simp only [reduceIte] at count
  simp only [step, close, h]
  split
  · refine ⟨?_, ?_, rfl, rfl⟩ <;> simp only [reduceIte] <;> omega
  · contradiction

/-- Once closed, another settlement or refund of the same position changes nothing. -/
theorem a_retry_changes_nothing (calls : List Call) (n m : Nat) (won : Bool) (h : (run calls).closings n = 1) :
    step (run calls) (.settle n m won) = run calls ∧ step (run calls) (.refund n) = run calls := by
  have := (run_good calls).once n
  have gone := take_none (n := n) (ps := (run calls).positions) (by omega)
  simp [step, close, gone]

/-- For the program's limits, the largest intermediate fits i128, and the payout and fees fit u64. -/
theorem settlement_fits_the_machine (c entry exit m : Nat) (won : Bool) (hc : c ≤ 1000000000)
    (he : entry < 2 ^ 63) (hx : exit < 2 ^ 63) :
    c * 1000 * (max entry exit - min entry exit) < 2 ^ 127 ∧ payout c m won + fee c m won < 2 ^ 64 := by
  constructor
  · have a : c * 1000 ≤ 1000000000000 := by omega
    have b : max entry exit - min entry exit ≤ 2 ^ 63 := by omega
    have := Nat.mul_le_mul a b
    omega
  · cases won <;> simp only [payout, fee, gross, loss] <;> simp <;> omega

/-- The signed form in `math.rs` and the unsigned form used in the ledger give the same payout and protocol fee. -/
theorem the_signed_form_agrees (c entry exit : Nat) (up : Bool) (he : 0 < entry) :
    let won := if up then decide (entry ≤ exit) else decide (exit ≤ entry)
    signedSettlement c entry exit up =
      (((payout c (magnitude c entry exit) won : Nat) : Int), ((protocolFee c (magnitude c entry exit) won : Nat) : Int)) := by
  have up_move : entry ≤ exit → magnitude c entry exit = c * 1000 * (exit - entry) / entry := by
    intro h; rw [magnitude, Nat.max_eq_right h, Nat.min_eq_left h]
  have down_move : exit ≤ entry → magnitude c entry exit = c * 1000 * (entry - exit) / entry := by
    intro h; rw [magnitude, Nat.max_eq_left h, Nat.min_eq_right h]
  have finish : ∀ (m : Nat) (raw : Int) (won : Bool), (raw = m ∧ won = true) ∨ (raw = -(m : Int) ∧ (won = false ∨ m = 0)) →
      (if 0 ≤ raw then ((c : Int) + min raw (5 * c) - min raw (5 * c) * 1000 / 10000, min raw (5 * c) * 1000 / 10000 * 2000 / 10000)
        else ((c : Int) - min (raw.natAbs : Int) c, 0)) =
      (((payout c m won : Nat) : Int), ((protocolFee c m won : Nat) : Int)) := by
    intro m raw won h
    cases won <;> simp only [payout, protocolFee, fee, gross, loss, reduceIte, Bool.false_eq_true, Bool.true_eq_false,
        and_true, and_false, false_or, true_or] at h ⊢ <;> split <;>
      rw [Prod.mk.injEq] <;> constructor <;> omega
  simp only [signedSettlement]
  rcases Nat.le_total entry exit with h | h
  · rw [up_move h]
    cases up
    · rw [show (if false = true then (exit : Int) - entry else (entry : Int) - exit) = -((exit - entry : Nat) : Int) by simp; omega, div_down]
      refine finish _ _ _ (.inr ⟨rfl, ?_⟩)
      by_cases same : exit = entry
      · subst same; simp
      · left; simp; omega
    · rw [show (if true = true then (exit : Int) - entry else (entry : Int) - exit) = ((exit - entry : Nat) : Int) by simp; omega, div_up]
      exact finish _ _ _ (.inl ⟨rfl, by simp [h]⟩)
  · rw [down_move h]
    cases up
    · rw [show (if false = true then (exit : Int) - entry else (entry : Int) - exit) = ((entry - exit : Nat) : Int) by simp; omega, div_up]
      exact finish _ _ _ (.inl ⟨rfl, by simp [h]⟩)
    · rw [show (if true = true then (exit : Int) - entry else (entry : Int) - exit) = -((entry - exit : Nat) : Int) by simp; omega, div_down]
      refine finish _ _ _ (.inr ⟨rfl, ?_⟩)
      by_cases same : exit = entry
      · subst same; simp
      · left; simp; omega

/-- With at most eight positions of at most 1,000 units and a pool of at least 100,000, the solvency check always passes. -/
theorem the_caps_already_imply_the_solvency_check (pool outstanding c : Nat) (hp : 100000000000 ≤ pool)
    (ho : outstanding ≤ 7 * 1000000000) (hc : c ≤ 1000000000) : Admitted pool outstanding c := by
  unfold Admitted
  omega
