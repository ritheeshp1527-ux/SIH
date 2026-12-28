# Directive: Milestone 5 — Full System Integration, Telemetry Verification, & Final Audit

## 1. Purpose & Scope
This directive establishes the Standard Operating Procedure (SOP) for Milestone 5:
1. End-to-end integration of the Multi-Leg Corridor QUBO formulation and Dynamic Programming (DP) baseline into the GreenFleet AI production API.
2. Comprehensive operational telemetry logging, reporting decoupled Solver Gaps and Model Gaps without misleading claims.
3. Verification of strict IMO ECA regulatory compliance across Mediterranean (May 2025 SOx ECA) and English Channel/North Sea corridors.
4. Execution of the deterministic Master System Audit validating Milestones 1 through 5, the full backend pytest suite, and frontend testing/build verification.

## 2. API Contract Specification
### Endpoint: `POST /api/v1/optimization/multileg`
- **Inputs**:
  - `vessel_id`: Target vessel identifier (e.g. `VES-001`).
  - `cargo_weight_tonnes`: Cargo payload (metric tons).
  - `departure_datetime`: UTC departure timestamp.
  - `deadline_hours`: Maximum permissible voyage duration (hours).
  - `speeds`: Optional discrete speed candidate grid (knots); defaults to `[12.0, 14.0, 16.0, 18.0]`.
  - `fuels`: Optional discrete fuel candidate list; defaults to available vessel fuels (`HFO`, `VLSFO`, `MGO`, `LNG`).
  - `solver_config`: Simulated annealing hyperparameters (initial/final temperature, cooling rate, steps).
- **Outputs**:
  - `status`: Completion status string.
  - `vessel_id`: Assigned vessel identifier.
  - `total_distance_nm`: Total voyage nautical miles across all corridor legs.
  - `total_transit_hours`: Sum of leg transit durations.
  - `total_cost_usd`: Total commercial voyage cost ($P_{\text{prop}} + P_{\text{aux}} + C_{\text{hire}} + \text{Tolls}$).
  - `total_fuel_tonnes`: Total bunker fuel consumed across all legs.
  - `total_ghg_tonnes`: Total lifecycle Well-to-Wake (WtW) GHG emissions ($CO_2e$).
  - `schedule`: Detailed per-leg schedule breakdown including leg ID, leg name, distance, speed, chosen fuel, ECA compliance badge, leg duration, leg cost, and emissions.
  - `solver_gap_pct`: Relative gap between Simulated Annealing ground state and exact brute-force QUBO energy.
  - `model_gap_pct`: Relative gap between QUBO rescored cost and Dynamic Programming exact optimum under time-aligned weather.
  - `qubo_variables_count`: Total binary decision and slack variables encoded.
  - `dp_states_evaluated`: Total state-space transitions evaluated by the DP baseline.
  - `eca_compliance_verified`: Boolean confirming 100% adherence to IMO ECA fuel constraints.
  - `audit_trace`: Cryptographically stamped execution metadata and telemetry.

## 3. Telemetry & Decoupled Gap Definitions
1. **Solver Gap**:
   $$\text{Solver Gap} = \frac{E_{\text{SA}} - E^*_{\text{QUBO}}}{|E^*_{\text{QUBO}}|} \times 100\%$$
   Measures how closely the heuristic Simulated Annealer converged to the true ground state of the QUBO matrix.
2. **Model Gap**:
   $$\text{Model Gap} = \frac{\text{Cost}_{\text{QUBO Plan}} - \text{Cost}_{\text{DP Optimum}}}{\text{Cost}_{\text{DP Optimum}}} \times 100\%$$
   Measures the discrepancy between the discretized quadratic proxy formulation and the exact time-continuous dynamic programming optimum.

## 4. Verification Checklist
- [x] Multi-leg corridor endpoint returns 200 OK with valid Pydantic response models.
- [x] Hard pruning guarantees 0 non-compliant fuels in designated ECA legs.
- [x] Decoupled gaps are reported transparently.
- [x] Milestones 1 to 4 verification scripts pass 100%.
- [x] Backend test suite passes 100% without regression.
- [x] Frontend test suite and production build pass with 0 errors.

