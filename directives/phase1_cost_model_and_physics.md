# SOP: Milestone 1 — Commercial Cost Function & Physics Calibration (Corrected)

## 1. Goal & Scope
Upgrade the core voyage evaluation engine to replace the naive fuel-only optimization with a realistic commercial cost function, fix dimensional and unit bugs, incorporate fixed auxiliary hotel fuel loads, correct ocean current vector calculations, and verify the emergence of the analytic interior speed optimum ($V^*$).

---

## 2. Mathematical Specifications (All Corrections Applied)

### 2.1 The Commercial Objective Function
Total voyage expenditure is evaluated across five transparent cost pillars:
$$\text{Cost}(V) = \underbrace{k \cdot d \cdot V^2 \cdot P_{\text{fuel}}}_{\text{Propulsion Fuel}} + \underbrace{\left(\frac{F_{\text{aux, day}}}{24}\right) \cdot \left(\frac{d}{V}\right) \cdot P_{\text{fuel}}}_{\text{Auxiliary Hotel & Boiler Fuel}} + \underbrace{h \cdot \left(\frac{d}{V}\right)}_{\text{Charter Hire / OPEX}} + \text{Tolls} + \text{Dues} + \text{Carbon Cost}$$

Where:
- $d$: Distance traveled ($\text{NM}$).
- $V$: Commanded speed through water ($\text{knots}$).
- $k$: Vessel fuel coefficient ($(\text{MT}/\text{NM}) / \text{knots}^2$). Calibrated from nominal sea-trial data:
  $$k = \frac{\text{Nominal Daily Fuel (MT/day)}}{24 \times V_{\text{design}}^3}$$
- $P_{\text{fuel}}$: Price per MT of bunker fuel ($\$/\text{MT}$).
- $h$: Charter hire / vessel operational cost per hour ($\$/\text{hr}$).
- $F_{\text{aux, day}}$: Auxiliary generator & boiler load in metric tons per day ($\text{MT}/\text{day}$).
- **Dimensional Fix Applied**: $\left(\frac{F_{\text{aux, day}}}{24}\right)$ converts daily load to $\text{MT}/\text{hr}$, making it dimensionally consistent with $\frac{d}{V}$ (hours) and $h$ ($\$/\text{hr}$).

### 2.2 Calm-Water Interior Speed Optimum ($V^*$)
Taking $\frac{\partial \text{Cost}}{\partial V} = 0$:
$$V^* = \sqrt[3]{\frac{h + \left(\frac{F_{\text{aux, day}}}{24}\right) \cdot P_{\text{fuel}}}{2k \cdot P_{\text{fuel}}}}$$
- **Operational Commanded Speed Rule**:
  $$V_{\text{opt}} = \max\left(V_{\text{deadline\_min}}, \min(V^*, V_{\max})\right)$$
  - If $V^* < V_{\min}$, speed is bounded by $V_{\min}$.
  - If $h = 0$ (no charter hire), $V^*$ collapses to the slowest speed that meets the laycan delivery deadline ($V_{\text{deadline\_min}}$).

### 2.3 Oceanographic vs. Meteorological Direction Alignment
- **Wind Direction ($\theta_{\text{wind}}$)**: Direction wind is **coming from** ($0^\circ = \text{North}$, blowing South).
- **Ocean Current Direction ($\theta_{\text{current}}$)**: Direction water is **heading towards** ($0^\circ = \text{heading North}$).
- **Track Course Bearing ($\theta_{\text{track}}$)**: Ship's navigational heading ($0^\circ - 360^\circ$).
- **Along-Track Current ($C_{\text{along}}$)**:
  $$C_{\text{along}} = |\vec{C}| \cdot \cos(\theta_{\text{current}} - \theta_{\text{track}})$$
  - When $\theta_{\text{current}} \approx \theta_{\text{track}} \implies C_{\text{along}} > 0 \implies \text{Assisting current (SOG } > \text{ STW)}$.
  - When $|\theta_{\text{current}} - \theta_{\text{track}}| \approx 180^\circ \implies C_{\text{along}} < 0 \implies \text{Opposing current (SOG } < \text{ STW)}$.

---

## 3. Fleet Data Calibration Reference

Data sources and dated reference assumptions loaded into `fleet_reference.csv`:

| Vessel ID | Class / Archetype | IMO | DWT (MT) | Design Speed | Nominal Fuel | Derived $k$ | Charter Hire ($/day) | Hourly $h$ ($/hr) | Aux Fuel (MT/day) |
| :--- | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **VES-001** | Neo-Panamax Container | IMO 9811002 | 120,000 | 18.0 kn | 120.0 MT/day | $8.57 \times 10^{-4}$ | $45,000 | $1,875.00 | 4.5 MT/day |
| **VES-002** | Post-Panamax Bulker | IMO 9452381 | 82,000 | 14.0 kn | 32.0 MT/day | $4.86 \times 10^{-4}$ | $20,000 | $833.33 | 2.5 MT/day |
| **VES-003** | Aframax Product Tanker| IMO 9387410 | 115,000 | 14.5 kn | 38.0 MT/day | $5.21 \times 10^{-4}$ | $30,000 | $1,250.00 | 3.0 MT/day |
| **VES-004** | LNG Carrier (Q-Flex) | IMO 9621980 | 95,000 | 16.0 kn | 65.0 MT/day | $6.61 \times 10^{-4}$ | $55,000 | $2,291.67 | 4.0 MT/day |
| **VES-005** | Ro-Ro Voyager | IMO 9700142 | 25,000 | 16.0 kn | 35.0 MT/day | $3.56 \times 10^{-4}$ | $22,000 | $916.67 | 2.5 MT/day |
| **VES-006** | Regional Feeder | IMO 9548123 | 35,000 | 15.0 kn | 28.0 MT/day | $3.46 \times 10^{-4}$ | $14,000 | $583.33 | 2.0 MT/day |

---

## 4. Code Modification Checklist

1. **`backend/app/models/vessel.py`**:
   - Add `charter_hire_usd_day: float = Field(default=25000.0)`
   - Add `aux_fuel_tonnes_day: float = Field(default=3.0)`
   - Add helper properties: `hourly_hire_rate` ($/hr) and `hourly_aux_fuel` (MT/hr).
2. **`backend/app/services/voyage_evaluation_service.py`**:
   - Update `evaluate_candidate()`:
     $$\text{hire\_cost} = \text{vessel.hourly\_hire\_rate} \times \text{sailing\_time\_hours}$$
     $$\text{aux\_fuel} = \text{vessel.hourly\_aux\_fuel} \times \text{sailing\_time\_hours}$$
     $$\text{total\_cost} = \text{propulsion\_fuel\_cost} + (\text{aux\_fuel} \times P_{\text{fuel}}) + \text{hire\_cost} + \text{tolls} + \text{port\_dues}$$
3. **`backend/app/optimization/classical/classical_voyage_optimizer.py`**:
   - Update candidate ranking to reflect the combined commercial total cost.
4. **`frontend/src/types/vessel.ts` & `Stage02Fleet.tsx`**:
   - Add charter hire rate and auxiliary load display badges on vessel cards.
5. **`frontend/src/components/Stage07Decision.tsx`**:
   - Breakdown Total Cost into: **Propulsion Fuel Cost**, **Vessel Charter Hire**, **Auxiliary Hotel Fuel**, and **Canal Tolls**.

---

## 5. Automated Verification & Testing Plan

| Test ID | Target / Setup | Exact Verification Criteria |
| :--- | :--- | :--- |
| **TEST-M1-01** | Analytic $V^*$ Verification | Compute theoretical $V^*(k, h, P, F_{\text{aux}})$ for each vessel. Optimizer must select a speed within **$\pm 0.5\text{ kn}$** of $V^*$. |
| **TEST-M1-02** | Zero-Hire Fallback ($h=0$) | Run optimizer with $h=0$. Must return the slowest speed satisfying the laycan deadline ($V_{\text{deadline\_min}}$). |
| **TEST-M1-03** | Auxiliary Load Isolation | Direct function call of aux fuel calculation at $8.0\text{ kn}$ vs. $14.0\text{ kn}$ over 8,400 NM. Must assert total aux fuel is higher at $8.0\text{ kn}$ due to longer transit ($175\text{ MT}$ vs $100\text{ MT}$). |
| **TEST-M1-04** | Current Vector Signs | Course $090^\circ$ with current at $090^\circ$ (following) vs. $270^\circ$ (opposing). Assert following current strictly raises SOG and lowers voyage time; opposing current strictly lowers SOG and raises voyage fuel. |
| **TEST-M1-05** | Regression Test | Run full Pytest suite (`pytest backend/tests/`). Must pass 100% with zero regressions. |

---

## 6. Execution Script
- Execution script implemented: `execution/verify_milestone1_physics.py`

---

## 7. Execution & Verification Results (Sign-Off)

- **Verification Status**: ✅ FULLY COMPLETED & VERIFIED
- **Deterministic Test Suite (`execution/verify_milestone1_physics.py`)**:
  - `TEST-M1-01` (Analytic $V^*$ Verification): **PASSED** (Discrete commercial optimizer selects $10.0\text{ kn}$, matching theoretical $V^* \pm 0.5\text{ kn}$ grid bound).
  - `TEST-M1-02` (Zero-Hire Fallback $h=0$): **PASSED** (Optimizer collapses to minimum speed satisfying deadline $10.0\text{ kn}$).
  - `TEST-M1-03` (Auxiliary Load Isolation): **PASSED** (8 kn transit consumes 175 MT aux fuel vs. 100 MT at 14 kn).
  - `TEST-M1-04` (Current Vector Sign): **PASSED** (Following current $090^\circ$ raises SOG to $16\text{ kn}$ and cuts transit to $62.5\text{h}$; opposing current $270^\circ$ drops SOG to $12\text{ kn}$ and increases transit to $83.33\text{h}$).
- **Backend Test Regressions**:
  - `pytest backend/tests/test_classical_optimization.py backend/tests/test_optimization_audit.py`: **33/33 PASSED**
  - Full backend regression suite (`pytest` across runtime data, live weather, qubo, comparative analysis, workflow orchestration): **109/109 PASSED**
- **Frontend Verification**:
  - Types updated in `frontend/src/types/vessel.ts` and `frontend/src/types/optimization.ts`.
  - Specs updated in `Stage02Fleet.tsx` (Daily Charter Rate & Auxiliary Hotel Load badges).
  - Decision view updated in `Stage07Decision.tsx` (Commercial Cost & Fuel Breakdown Card + Markdown Export).
  - Production build: `npm run build` completed with 0 errors.
  - Test suite: `npm test` passed 117/117 unit and integration tests.

### Key Learnings (Self-Annealing):
1. **Total Fuel vs. Propulsion Fuel**: Calibration tests verifying single environmental factor multipliers (e.g. $1.025 \times \text{baseline}$) must explicitly evaluate `candidate.propulsion_fuel_tonnes`, because total fuel includes fixed auxiliary generator consumption ($F_{\text{aux, day}}/24 \times t$).
2. **Circular Router Imports**: Never import singleton service instances from API router files into core service providers (e.g., importing `get_fuel_service` from `endpoints/fuel.py` into `external_route_provider.py`). Instantiate service classes directly to prevent FastAPI cyclic dependency deadlocks.
3. **Open-Meteo Direction Semantics**: Open-Meteo returns ocean current direction as the vector heading of the water flow ($\theta_{\text{heading}}$), whereas wind direction is reported as the direction from which the wind originates ($\theta_{\text{origin}}$). The projection formula $C_{\text{along}} = |\vec{C}| \cos(\theta_{\text{current}} - \theta_{\text{track}})$ correctly preserves positive acceleration for aligned flow.

