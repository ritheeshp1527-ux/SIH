# SOP: Milestone 4 — Multi-Leg Corridor Routing & QUBO Upgrade

## 1. Goal & Scope
Implement multi-leg passage optimization with explicit IMO Emission Control Area (ECA) boundary segmentation, hard variable pruning for regulatory compliance, a mathematically sound multi-leg QUBO formulation with integer slack bits and global scaling, an exact Dynamic Programming (DP) baseline solver, and decoupled reporting of the **Solver Gap** vs. the **Model Gap**.

---

## 2. Corridor Segmentation & Regulatory Borders

### 2.1 Singapore to Rotterdam Corridor Segmentation
The route is partitioned into 6 distinct legs respecting international maritime regulatory jurisdictions:
1. **Leg 1: Singapore Strait & Malacca** (Non-ECA, high coastal traffic, constrained speed).
2. **Leg 2: Indian Ocean & Arabian Sea** (Non-ECA, open deep sea).
3. **Leg 3: Red Sea & Suez Canal Transit** (Non-ECA, canal speed restriction $\le 8.5\text{ kn}$).
4. **Leg 4: Mediterranean Sea** (SOx ECA — in effect since 1 May 2025; sulfur cap $\le 0.10\%$).
5. **Leg 5: Open Atlantic & Bay of Biscay** (Non-ECA, open ocean transit).
6. **Leg 6: English Channel & North Sea** (SECA / ECA; sulfur cap $\le 0.10\%$).

### 2.2 Hard ECA Variable Pruning
- Fuels with sulfur $> 0.10\%$ (e.g. standard HFO) are strictly non-compliant in ECA zones unless the vessel has an approved exhaust gas cleaning system (SOx scrubber).
- Rather than adding a soft penalty term $H_{\text{ECA}}$, non-compliant decision variables $x_{l, s, f}$ for ECA legs (Legs 4 & 6) are **pruned entirely** from the candidate variable set.
- **Benefit**: Zero parameter tuning for $P_{\text{ECA}}$ and fewer binary variables in the QUBO matrix.

---

## 3. Multi-Leg QUBO Mathematical Formulation

### 3.1 Decision & Slack Variables
- Binary variables $x_{l, s, f} \in \{0, 1\}$ for each leg $l \in \{1, \dots, L\}$, speed $s \in S$, and compliant fuel $f \in F_l$.
- Binary slack bits $s_b \in \{0, 1\}$ for $b = 0, \dots, B-1$, where the integer slack duration is $S = \sum_{b=0}^{B-1} 2^b s_b$ hours.

### 3.2 Global Cost Normalization
- Global min cost: $C_{\min} = \sum_{l=1}^L \min_{s, f} c(l, s, f)$
- Global max cost: $C_{\max} = \sum_{l=1}^L \max_{s, f} c(l, s, f)$
- Normalized cost weight:
  $$w(l, s, f) = \frac{c(l, s, f) - \min_{s', f'} c(l, s', f')}{C_{\max} - C_{\min}}$$
  *(Single global scale preserves authentic trade-offs across legs without distorting long vs short segments).*

### 3.3 The Multi-Leg Hamiltonian
$$H(x, s) = \sum_{l, s, f} w(l, s, f) x_{l, s, f} + \sum_{l=1}^L P_{\text{leg}} \left(\sum_{s, f} x_{l, s, f} - 1\right)^2 + P_{\text{time}} \left(\frac{\sum_{l, s, f} t(l, s) x_{l, s, f} + \sum_{b} 2^b s_b - D}{D}\right)^2$$

Where:
- $P_{\text{leg}}$: Penalty enforcing one choice per leg.
- $P_{\text{time}}$: Penalty enforcing global arrival deadline $T_{\text{voyage}} \le D$.
- Dividing time residual by $D$ prevents hour-squared values ($\sim 10^5$) from swamping normalized costs ($\sim 1$).

---

## 4. Dynamic Programming (DP) Exact Baseline

To solve the time-aligned multi-leg routing problem exactly:
- State: $(l, t_{\text{elapsed}})$, where $l \in \{1, \dots, L\}$ and $t_{\text{elapsed}} \le D$.
- Recurrence:
  $$V(l, t) = \min_{s, f \in \text{Compliant}(l)} \left[ \text{Cost}(l, s, f, t) + V(l+1, t + t(l, s, t)) \right]$$
- Base case: $V(L+1, t) = 0$ if $t \le D$, else $\infty$.

---

## 5. Decoupled Gap Reporting

The system computes and reports two separate validation gaps:
1. **Solver Gap**: Annealer vs. Exact QUBO Optimum (measures simulated annealing convergence efficiency).
2. **Model Gap**: QUBO Plan re-scored under time-aligned weather vs. DP Exact Optimum (measures nominal-schedule discretization accuracy).

---

## 6. Implementation Checklist

1. **`backend/app/optimization/qubo/multileg_qubo_builder.py`**:
   - Leg-segmented corridor model with ECA boundary checks (Med + Channel/North Sea).
   - Hard variable pruning for non-compliant fuels on ECA legs.
   - Global cost normalization and integer slack bits for deadline penalty.
2. **`backend/app/optimization/classical/dynamic_programming_optimizer.py`**:
   - Exact DP solver over $(l, t_{\text{elapsed}})$.
3. **`backend/app/models/optimization.py`**:
   - Add `MultiLegQUBOSummary` and gap reporting models.
4. **`execution/verify_milestone4_multileg.py`**:
   - Test ECA exclusion, integer slack bit representation, DP vs brute-force equivalence, and decoupled gap reporting.

