# STANDREAD NEXT — Starting XI Optimization Formulation (MILP)

**Implemented Reference:** `services/tacticalmind/optimizer.py` (SciPy `1.17.1` HiGHS MILP solver; OR-Tools compatible formulation)

---

## 1. Objective Function

Maximize over binary assignment variables $x_{p,s} \in \{0, 1\}$ (player $p$ assigned to formation slot $s$):

$$J(x) = \sum_{p,s} x_{p,s} \left( w_1 T_{p,s} + w_2 M_{p,s} + w_3 C_{p} + w_4 F_{p} - w_5 R_{p} \right)$$

| Symbol | Meaning |
| --- | --- |
| $T_{p,s}$ | Tactical suitability of player $p$ in formation slot $s$ |
| $M_{p,s}$ | Opposition matchup advantage for slot $s$ vs expected opponent |
| $C_{p}$ | Collective team compatibility / chemistry contribution |
| $F_{p}$ | Current form and verified physical readiness |
| $R_{p}$ | Tactical, fatigue, and workload risk penalty |
| $w_1..w_5$ | Manager-configurable strategy weights |

---

## 2. Hard Feasibility Constraints (100% Enforced)

1. **Exact slot coverage:** $\forall s, \sum_{p} x_{p,s} = 1$ (e.g., `4-3-3`, `4-2-3-1`, `3-5-2`, `4-4-2` → exact 11 players).
2. **At most one slot per player:** $\forall p, \sum_{s} x_{p,s} \le 1$.
3. **Availability & eligibility:** If `available == False` or `eligible == False`, force $x_{p,s} = 0$ for all $s$.
4. **Positional compatibility:** If slot position $\notin$ player's eligible positions, force $x_{p,s} = 0$.
5. **Top-K distinct feasible alternatives:** After each optimal lineup $X^{(k)}$, add integer nogood cut:
   $$\sum_{(p,s) \in X^{(k)}} x_{p,s} \le 10$$
   guaranteeing every returned lineup differs by at least 1 player-slot assignment.

---

## 3. All 10 Manager-Configurable Selection Strategies

`best_overall`, `opposition_specific`, `high_pressing`, `counterattacking`, `possession`, `defensive`, `physical`, `rotation`, `youth_development`, `second_leg` — each maps to a transparent, auditable weight vector $(w_1, w_2, w_3, w_4, w_5)$ plus optional age/load modifiers.

**Solver Performance Target:** `p95 < 5,000 ms` from indexed squad data (`scipy.optimize.milp` HiGHS verified on a 19-player [17 available+eligible] × 11-slot top-3 unit test under `5,000 ms`).

