"""
Milestone 5 Deterministic Verification Script:
Full System Integration, Telemetry Verification, & Final Audit
=============================================================
Tests:
  1. TEST-M5-01: Multi-Leg Optimization Endpoint Contract & Corridor Alignment
  2. TEST-M5-02: Hard ECA Boundary Enforcement in Synthesized Schedule
  3. TEST-M5-03: Decoupled Telemetry & Audit Provenance Integrity
  4. TEST-M5-04: End-to-End DP vs. QUBO Solution Consistency
"""

import sys
import os
import math
from datetime import datetime, timezone

# Ensure project root is in sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from backend.app.models.optimization import (
    MultiLegOptimizationRequest,
    MultiLegOptimizationResponse,
    SimulatedAnnealingConfig,
)
from backend.app.api.v1.endpoints.optimization import (
    run_multileg_optimization,
    get_sample_multileg_request,
)
from backend.app.optimization.qubo.multileg_qubo_builder import (
    STANDARD_SINGAPORE_ROTTERDAM_LEGS
)


def run_test_m5_01_endpoint_contract():
    print("--- Running TEST-M5-01: Multi-Leg Optimization Endpoint Contract ---")
    req = get_sample_multileg_request()
    res: MultiLegOptimizationResponse = run_multileg_optimization(req)

    assert res.status == "multileg_optimization_complete", f"Unexpected status: {res.status}"
    assert len(res.schedule) == 6, f"Expected 6 corridor legs, got {len(res.schedule)}"

    total_expected_dist = sum(l.distance_nm for l in STANDARD_SINGAPORE_ROTTERDAM_LEGS)
    assert abs(res.total_distance_nm - total_expected_dist) < 1.0, (
        f"Expected total distance ~{total_expected_dist} NM, got {res.total_distance_nm}"
    )

    assert res.total_transit_hours <= req.deadline_hours, (
        f"Total transit hours {res.total_transit_hours} exceeds deadline {req.deadline_hours}"
    )

    sum_costs = sum(item.cost_usd for item in res.schedule)
    assert abs(res.total_cost_usd - sum_costs) < 1.0, (
        f"Schedule cost sum {sum_costs} does not match total cost {res.total_cost_usd}"
    )

    print(f"  [PASS] Schedule generated: 6 legs, {res.total_distance_nm} NM, "
          f"{res.total_transit_hours} hrs, Total Cost: ${res.total_cost_usd:,.2f}")


def run_test_m5_02_hard_eca_enforcement():
    print("--- Running TEST-M5-02: Hard ECA Boundary Enforcement in Schedule ---")
    req = MultiLegOptimizationRequest(
        vessel_id="VES-001",
        cargo_weight_tonnes=60000.0,
        deadline_hours=650.0,
        candidate_speeds=[12.0, 14.0, 16.0, 18.0],
        candidate_fuels=["HFO", "VLSFO", "MGO", "LNG"],
        solver_config=SimulatedAnnealingConfig(random_seed=42)
    )
    res = run_multileg_optimization(req)

    assert res.eca_compliance_verified is True, "ECA compliance must be verified as True"

    for item in res.schedule:
        if item.is_eca:
            assert item.fuel_id != "HFO", (
                f"Violated ECA rule! Leg {item.leg_id} ({item.leg_name}) is designated ECA but assigned {item.fuel_id}"
            )
            print(f"  [PASS] ECA Leg {item.leg_id} ({item.leg_name}): Assigned compliant fuel {item.fuel_id} at {item.speed_knots} kn")
        else:
            print(f"  [INFO] Non-ECA Leg {item.leg_id} ({item.leg_name}): Assigned {item.fuel_id} at {item.speed_knots} kn")


def run_test_m5_03_telemetry_and_audit():
    print("--- Running TEST-M5-03: Decoupled Telemetry & Audit Provenance Integrity ---")
    req = get_sample_multileg_request()
    res = run_multileg_optimization(req)

    # 1. Telemetry fields
    assert isinstance(res.solver_gap_pct, float), "solver_gap_pct must be float"
    assert isinstance(res.model_gap_pct, float), "model_gap_pct must be float"
    assert res.solver_gap_pct >= 0.0, "Solver gap cannot be negative"
    assert res.model_gap_pct >= 0.0, "Model gap cannot be negative"

    # 2. Audit trace fields
    trace = res.audit_trace
    required_keys = [
        "timestamp_utc", "vessel_id", "has_scrubber", "cargo_weight_tonnes",
        "deadline_hours", "legs_evaluated", "qubo_total_variables",
        "qubo_decision_vars", "qubo_slack_bits", "dp_states_evaluated",
        "dp_optimal_cost_usd", "dp_optimal_time_hours", "sa_iterations_executed",
        "solver_gap_pct", "model_gap_pct"
    ]
    for key in required_keys:
        assert key in trace, f"Missing required audit trace field: {key}"

    print(f"  [PASS] Solver Gap: {res.solver_gap_pct:.2f}%, Model Gap: {res.model_gap_pct:.2f}%")
    print(f"  [PASS] QUBO Variables: {res.qubo_variables_count} ({trace['qubo_decision_vars']} decision + {trace['qubo_slack_bits']} slack bits)")
    print(f"  [PASS] DP States Evaluated: {res.dp_states_evaluated}, SA Iterations: {trace['sa_iterations_executed']}")


def run_test_m5_04_dp_vs_qubo_consistency():
    print("--- Running TEST-M5-04: End-to-End DP vs QUBO Consistency ---")
    req = MultiLegOptimizationRequest(
        vessel_id="VES-001",
        cargo_weight_tonnes=60000.0,
        deadline_hours=650.0,
        candidate_speeds=[12.0, 14.0, 16.0, 18.0],
        candidate_fuels=["HFO", "VLSFO"],
        solver_config=SimulatedAnnealingConfig(random_seed=123)
    )
    res = run_multileg_optimization(req)
    trace = res.audit_trace

    dp_cost = trace["dp_optimal_cost_usd"]
    dp_time = trace["dp_optimal_time_hours"]

    # QUBO schedule cost and DP cost should be very close (model gap <= 5%)
    assert res.model_gap_pct <= 5.0, (
        f"Model gap {res.model_gap_pct}% exceeds 5% threshold! DP Cost: ${dp_cost:,.2f}, QUBO Cost: ${res.total_cost_usd:,.2f}"
    )

    # Both must respect deadline
    assert res.total_transit_hours <= req.deadline_hours, "QUBO exceeded deadline"
    assert dp_time <= req.deadline_hours, "DP exceeded deadline"

    print(f"  [PASS] DP Cost: ${dp_cost:,.2f} ({dp_time}h) vs. QUBO Cost: ${res.total_cost_usd:,.2f} ({res.total_transit_hours}h)")
    print(f"  [PASS] Consistency verified within {res.model_gap_pct:.2f}% relative gap.")


def main():
    print("================================================================================")
    print("     GREENFLEET AI - MILESTONE 5 SYSTEM INTEGRATION & AUDIT VERIFICATION       ")
    print("================================================================================")
    tests = [
        ("TEST-M5-01: Multi-Leg Optimization Endpoint Contract", run_test_m5_01_endpoint_contract),
        ("TEST-M5-02: Hard ECA Boundary Enforcement in Schedule", run_test_m5_02_hard_eca_enforcement),
        ("TEST-M5-03: Decoupled Telemetry & Audit Provenance", run_test_m5_03_telemetry_and_audit),
        ("TEST-M5-04: DP vs QUBO Consistency", run_test_m5_04_dp_vs_qubo_consistency),
    ]

    passed = 0
    for name, test_fn in tests:
        try:
            test_fn()
            passed += 1
            print()
        except AssertionError as e:
            print(f"  [FAIL] {name}: {e}\n")
            sys.exit(1)
        except Exception as e:
            print(f"  [ERROR] {name}: {e}\n")
            sys.exit(1)

    print("================================================================================")
    print(f"     ALL {passed}/{len(tests)} MILESTONE 5 INTEGRATION AUDIT TESTS PASSED       ")
    print("================================================================================")


if __name__ == "__main__":
    main()
