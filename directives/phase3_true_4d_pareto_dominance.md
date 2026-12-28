# SOP: Milestone 3 — True 4-Objective Pareto Dominance

## 1. Goal & Scope
Upgrade and mathematically verify the multi-objective decision analysis engine in `backend/app/services/comparative_analysis_service.py` to evaluate true 4-objective Pareto dominance over $(\text{Cost}, \text{Time}, \text{Fuel}, \text{Lifecycle GHG})$. Ensure that the non-dominated frontier matches brute-force pairwise verification with zero false positives (no dominated points kept) and zero false negatives (no non-dominated points dropped). Enhance the frontend visualization in `Stage06Compare.tsx` to clearly distinguish 4D-optimal points from 2D planar projections.

---

## 2. Mathematical Definition of 4D Dominance

Let candidate $c \in \mathcal{C}_{\text{feasible}}$ have objective vector:
$$\mathbf{y}(c) = \begin{pmatrix} y_{\text{cost}}(c) \\ y_{\text{time}}(c) \\ y_{\text{fuel}}(c) \\ y_{\text{ghg}}(c) \end{pmatrix}$$
where:
- $y_{\text{cost}}$: `total_voyage_cost_usd` (\$)
- $y_{\text{time}}$: `total_voyage_time_hours` (hours)
- $y_{\text{fuel}}$: `fuel_consumption_tonnes` (MT)
- $y_{\text{ghg}}$: `lifecycle_ghg_tonnes` ($\text{MT CO}_2\text{e}$)

### 2.1 Dominance Relation ($A \succ_{4D} B$)
Candidate $A$ **dominates** candidate $B$ in 4D if and only if:
$$\forall k \in \{1, 2, 3, 4\}, \quad y_k(A) \le y_k(B) \quad \land \quad \exists j \in \{1, 2, 3, 4\}, \quad y_j(A) < y_j(B)$$

### 2.2 Pareto Frontier ($\mathcal{P}_{4D}$)
A candidate $C$ belongs to the non-dominated Pareto frontier $\mathcal{P}_{4D}$ if and only if:
$$\nexists \, O \in \mathcal{C}_{\text{feasible}} \quad \text{such that} \quad O \succ_{4D} C$$

### 2.3 Tie-Breaking & Uniqueness
If two distinct candidates have identical objective vectors $\mathbf{y}(A) = \mathbf{y}(B)$, neither dominates the other under Pareto definition. To maintain deterministic reproducibility:
- Group identical objective vectors.
- Retain the representative candidate with the lexicographically smallest `decision_id`.

### 2.4 Balanced Compromise (Normalized Ideal Point Distance)
Across $\mathcal{P}_{4D}$, the ideal point is:
$$y_k^* = \min_{c \in \mathcal{P}_{4D}} y_k(c), \quad y_k^{\text{nadir}} = \max_{c \in \mathcal{P}_{4D}} y_k(c)$$
Normalized Euclidean distance:
$$\mathcal{D}(c) = \sqrt{\sum_{k=1}^{4} \left(\frac{y_k(c) - y_k^*}{y_k^{\text{nadir}} - y_k^* + \epsilon}\right)^2}$$
Candidate with $\min \mathcal{D}(c)$ is recommended as the `BALANCED` operational trade-off.

---

## 3. Implementation Checklist

1. **`backend/app/services/comparative_analysis_service.py`**:
   - Refactor `_calculate_pareto_front(candidates)` to strictly apply the 4D dominance operator over (Cost, Time, Fuel, GHG).
   - Add deterministic deduplication and sorting.
   - Maintain backward-compatibility for priority recommendations (`COST`, `TIME`, `FUEL`, `GHG`, `CO2`, `BALANCED`).
2. **`frontend/src/components/Stage06Compare.tsx`**:
   - Add multi-objective projection selector: allow user to inspect (Cost vs Time), (Cost vs GHG), and (Fuel vs Time).
   - Display a clear note explaining that solutions interior on a 2D projection may be optimal in the remaining dimensions (Fuel / GHG).
3. **`execution/verify_milestone3_pareto.py`**:
   - Deterministic test script verifying:
     - `TEST-M3-01`: 4D Pareto equivalence with exhaustive brute-force pairwise filter on random synthetic test vectors.
     - `TEST-M3-02`: Zero false positives (no dominated vector in frontier).
     - `TEST-M3-03`: Zero false negatives (no non-dominated vector omitted).
     - `TEST-M3-04`: Real backend candidate evaluation yields verified non-dominated set.

---

## 4. Verification Results & Sign-Off

- **Verification Status**: ✅ FULLY COMPLETED & VERIFIED
- **Deterministic Test Suite (`execution/verify_milestone3_pareto.py`)**:
  - `TEST-M3-01` (Synthetic 4D Pareto Equivalence): **PASSED** (On a 500-vector random candidate set, the 4D Pareto frontier matched the independent brute-force pairwise oracle with 100% equivalence, identifying 74 non-dominated solutions).
  - `TEST-M3-02` (Zero False Positive Rate): **PASSED** (0% False Positives; every candidate retained in the Pareto front is verified non-dominated by any other candidate).
  - `TEST-M3-03` (Zero False Negative Rate): **PASSED** (0% False Negatives; every discarded candidate is verified to be strictly dominated or a duplicate tie).
  - `TEST-M3-04` (Real Backend Evaluation & Recommendation Containment): **PASSED** (On a real Singapore-Rotterdam passage, identified 40 distinct non-dominated operational candidates; all 6 priority recommendations—`COST`, `TIME`, `FUEL`, `GHG`, `CO2`, `BALANCED`—strictly belong to the verified Pareto set).
- **Backend Regression Suite**:
  - `pytest backend/tests/test_comparative_analysis.py`: **39/39 PASSED**
- **Frontend Verification**:
  - Updated `Stage06Compare.tsx` with interactive 4D projection toggling (`Cost vs Time`, `Cost vs GHG`, `Fuel vs Time`), dynamic axis bounds, and 4D Pareto indicator.
  - Production build: `npm run build` completed with 0 errors.
  - Test suite: `npm test` passed 117/117 unit and integration tests.

### Key Learnings (Self-Annealing):
1. **Canonical 4D Independence**: Operational $\text{CO}_2$ is linearly tied to Fuel consumption for a given fuel type, whereas Lifecycle GHG captures well-to-wake upstream feedstock and production footprints. Evaluating Pareto dominance over the canonical 4-tuple $(\text{Cost}, \text{Time}, \text{Fuel}, \text{Lifecycle GHG})$ avoids collinear degradation while preserving fuel pathway diversity.
2. **Deterministic Tie-Breaking**: When multiple candidate configurations achieve identical objective outcomes, grouping candidates by their rounded objective vector and deterministically selecting $\min(\text{decision\_id})$ ensures 100% reproducible frontiers across test runs.

