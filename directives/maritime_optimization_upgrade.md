# SOP: Maritime Fleet & Voyage Optimization Architecture Upgrade

## 1. Objective
Execute the system-wide upgrade of GreenFleet AI based on the verified review document (`docs/GREENFLEET_AI_TECHNICAL_SPECIFICATION.pdf`):
1. **Commercial Cost Function**: Add charter hire rate ($h$) and auxiliary fuel load ($F_{\text{aux}}$) to create realistic interior speed optimum ($V^*$).
2. **Current Vector Correction**: Align oceanographic current heading direction with navigational course bearing.
3. **True 4D Pareto Dominance**: Compute simultaneous non-dominance over (Cost, Time, Fuel, GHG).
4. **Dynamic Weather Time-Alignment**: Evaluate weather forecasts dynamically based on speed-dependent arrival timestamps.
5. **Multi-Leg QUBO Optimization**: Segment routes into legs with per-leg speed/fuel selection, ECA compliance, and Dynamic Programming benchmarking.

## 2. Operating Principles
- **Layer 1 (Directives)**: This document and sub-SOPs define goals, inputs, formulas, and expected outputs.
- **Layer 2 (Orchestration)**: Read directives, run deterministic execution scripts, verify tests, self-anneal on errors, and report progress.
- **Layer 3 (Execution)**: Python scripts in `execution/` handle deterministic tasks (data migrations, test validations, mathematical checks).

## 3. Workflows & Phases Status
- **Milestone 1**: Commercial Cost Model & Physics Calibration (`directives/phase1_cost_model_and_physics.md`) — ✅ **COMPLETE** (Verified via `execution/verify_milestone1_physics.py`)
- **Milestone 2**: Dynamic Weather Time Synchronization & Climatology (`directives/phase2_dynamic_weather_time_alignment.md`) — ✅ **COMPLETE** (Verified via `execution/verify_milestone2_weather.py`)
- **Milestone 3**: True 4D Pareto Dominance Engine (`directives/phase3_true_4d_pareto_dominance.md`) — ✅ **COMPLETE** (Verified via `execution/verify_milestone3_pareto.py`)
- **Milestone 4**: Multi-Leg Corridor Routing & Dynamic Programming QUBO (`directives/phase4_multileg_corridor_and_qubo.md`) — ✅ **COMPLETE** (Verified via `execution/verify_milestone4_multileg.py`)
- **Milestone 5**: Full Integration, Telemetry Verification & Final Audit (`directives/phase5_final_integration_and_audit.md`) — ✅ **COMPLETE** (Verified via `execution/verify_milestone5_integration.py` & `execution/run_full_system_verification.py`)

## 4. Verification Standard
- Master Verification Suite (`execution/run_full_system_verification.py`): 100% of all 5 milestones passed.
- Backend Test Suite: 142/142 tests passing (`pytest backend/tests`).
- Frontend Test Suite: 117/117 tests passing (`node --test frontend/src/tests/*.test.mjs --run`).
- Production Build: 0 errors (`npm run build`).
- Decoupled Metrics: Solver Gap vs. Model Gap transparently distinguished.


