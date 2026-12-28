"""
Deterministic Verification Script for Milestone 3: True 4-Objective Pareto Dominance.
Tests:
  1. TEST-M3-01: Synthetic 4D Pareto Equivalence (Random 500-vector set vs Independent Brute Force).
  2. TEST-M3-02: Zero False Positives (No dominated point kept in frontier).
  3. TEST-M3-03: Zero False Negatives (Every omitted point is strictly dominated or an identical tie).
  4. TEST-M3-04: Real Backend Evaluation & Priority Recommendation Containment.
"""

import sys
import random
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import List, Tuple

# Add project root to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from backend.app.models.optimization import VoyageCandidate, VoyageOptimizationRequest
from backend.app.models.decision_analysis import ComparativeAnalysisRequest
from backend.app.services.comparative_analysis_service import ComparativeAnalysisService


def create_mock_candidate(
    cid: str,
    cost: float,
    time_h: float,
    fuel: float,
    ghg: float
) -> VoyageCandidate:
    now = datetime(2026, 10, 15, 8, 0, 0, tzinfo=timezone.utc)
    return VoyageCandidate(
        decision_id=cid,
        vessel_id="VES-TEST",
        vessel_name="Test Vessel",
        vessel_type="Container",
        route_id="RT-TEST",
        route_name="Test Route",
        fuel_id="VLSFO",
        fuel_name="Very Low Sulfur Fuel Oil",
        cargo_tonnes=50000.0,
        distance_nm=8400.0,
        cruising_speed_knots=14.0,
        effective_speed_knots=14.0,
        sailing_time_hours=time_h,
        port_wait_hours=0.0,
        total_voyage_time_hours=time_h,
        departure_datetime=now,
        arrival_datetime=now + timedelta(hours=time_h),
        deadline_datetime=now + timedelta(days=35),
        deadline_margin_hours=100.0,
        fuel_consumption_tonnes=fuel,
        propulsion_fuel_tonnes=fuel,
        aux_fuel_tonnes=0.0,
        fuel_cost_usd=cost * 0.7,
        charter_hire_cost_usd=cost * 0.3,
        route_cost_usd=0.0,
        total_voyage_cost_usd=cost,
        operational_co2_tonnes=fuel * 3.114,
        lifecycle_ghg_tonnes=ghg,
        cargo_utilization_pct=80.0,
        demo_environmental_fuel_factor=1.0,
        weather_risk_level="LOW",
        is_feasible=True,
        infeasibility_reasons=[]
    )


def independent_brute_force_pareto_4d(
    candidates: List[VoyageCandidate]
) -> List[str]:
    """
    Independent ground-truth implementation of 4D Pareto filtering:
    A strictly dominates B iff (A_k <= B_k for all 4) and (A_k < B_k for at least one).
    """
    def obj(c: VoyageCandidate) -> Tuple[float, float, float, float]:
        return (
            round(c.total_voyage_cost_usd, 2),
            round(c.total_voyage_time_hours, 2),
            round(c.fuel_consumption_tonnes, 2),
            round(c.lifecycle_ghg_tonnes, 2)
        )

    # Deduplicate ties deterministically
    unique_candidates = {}
    for c in candidates:
        o = obj(c)
        if o not in unique_candidates or c.decision_id < unique_candidates[o].decision_id:
            unique_candidates[o] = c

    cands = list(unique_candidates.values())
    non_dominated = []

    for i, a in enumerate(cands):
        a_obj = obj(a)
        is_dom = False
        for j, b in enumerate(cands):
            if i == j:
                continue
            b_obj = obj(b)
            # b dominates a?
            if all(b_val <= a_val for b_val, a_val in zip(b_obj, a_obj)) and any(b_val < a_val for b_val, a_val in zip(b_obj, a_obj)):
                is_dom = True
                break
        if not is_dom:
            non_dominated.append(a.decision_id)

    return sorted(non_dominated)


def run_test_m3_01_synthetic_4d_pareto():
    print("--- Running TEST-M3-01: Synthetic 4D Pareto Equivalence (500 Candidates) ---")
    random.seed(42)
    service = ComparativeAnalysisService()

    candidates: List[VoyageCandidate] = []
    for i in range(500):
        c = create_mock_candidate(
            cid=f"CAND-{i:04d}",
            cost=round(random.uniform(500_000, 3_000_000), 2),
            time_h=round(random.uniform(300, 800), 2),
            fuel=round(random.uniform(800, 3_500), 2),
            ghg=round(random.uniform(2_500, 11_000), 2)
        )
        candidates.append(c)

    # 1. Run service implementation
    service_front = service._calculate_pareto_front(candidates)
    service_ids = sorted([c.decision_id for c in service_front])

    # 2. Run independent brute-force oracle
    oracle_ids = independent_brute_force_pareto_4d(candidates)

    assert service_ids == oracle_ids, (
        f"Service front ({len(service_ids)}) does not match Oracle ({len(oracle_ids)}):\n"
        f"Diff in service but not oracle: {set(service_ids) - set(oracle_ids)}\n"
        f"Diff in oracle but not service: {set(oracle_ids) - set(service_ids)}"
    )

    print(f"Total Evaluated: {len(candidates)} candidates")
    print(f"Non-Dominated 4D Pareto Frontier Size: {len(service_ids)} candidates")
    print("✓ TEST-M3-01 PASSED: Service exactly matches independent brute-force oracle on 500-vector dataset.")


def run_test_m3_02_and_03_zero_error_rates():
    print("\n--- Running TEST-M3-02 & TEST-M3-03: Zero False Positive & False Negative Rates ---")
    random.seed(99)
    service = ComparativeAnalysisService()

    candidates: List[VoyageCandidate] = []
    for i in range(250):
        candidates.append(
            create_mock_candidate(
                cid=f"CAND-{i:04d}",
                cost=round(random.uniform(1_000_000, 2_500_000), 2),
                time_h=round(random.uniform(400, 700), 2),
                fuel=round(random.uniform(1_200, 2_800), 2),
                ghg=round(random.uniform(3_800, 9_000), 2)
            )
        )

    pareto = service._calculate_pareto_front(candidates)
    pareto_ids = set(c.decision_id for c in pareto)

    def get_4d(c: VoyageCandidate):
        return (
            round(c.total_voyage_cost_usd, 2),
            round(c.total_voyage_time_hours, 2),
            round(c.fuel_consumption_tonnes, 2),
            round(c.lifecycle_ghg_tonnes, 2)
        )

    # TEST-M3-02: Zero False Positives
    for p in pareto:
        p_vec = get_4d(p)
        for other in candidates:
            if other.decision_id == p.decision_id:
                continue
            o_vec = get_4d(other)
            if all(o <= p_val for o, p_val in zip(o_vec, p_vec)) and any(o < p_val for o, p_val in zip(o_vec, p_vec)):
                raise AssertionError(f"FALSE POSITIVE: Member {p.decision_id} is dominated by {other.decision_id}!")

    print("✓ TEST-M3-02 PASSED: 0% False Positive Rate (No dominated candidate exists in Pareto front).")

    # TEST-M3-03: Zero False Negatives
    omitted = [c for c in candidates if c.decision_id not in pareto_ids]
    for o in omitted:
        o_vec = get_4d(o)
        is_justified = False
        for p in pareto:
            p_vec = get_4d(p)
            if all(p_val <= o_val for p_val, o_val in zip(p_vec, o_vec)):
                # Either strictly dominates or is equal with a lower decision_id
                is_justified = True
                break
        assert is_justified, f"FALSE NEGATIVE: Candidate {o.decision_id} was dropped without being dominated or tied by a Pareto member!"

    print("✓ TEST-M3-03 PASSED: 0% False Negative Rate (Every omitted candidate is strictly dominated or tied).")


def run_test_m3_04_backend_evaluation_integration():
    print("\n--- Running TEST-M3-04: Real Backend Evaluation & Recommendation Containment ---")
    service = ComparativeAnalysisService()
    t_dep = datetime(2026, 10, 15, 8, 0, 0, tzinfo=timezone.utc)
    req = ComparativeAnalysisRequest(
        voyage_request=VoyageOptimizationRequest(
            source_port_id="SGSIN",
            destination_port_id="NLRTM",
            cargo_weight_tonnes=50000.0,
            departure_datetime=t_dep,
            deadline_datetime=t_dep + timedelta(days=35),
            speed_grid_step_knots=1.0
        ),
        priority="balanced",
        top_k=3
    )

    resp = service.analyze(req)
    pareto_front = resp.pareto_front
    pareto_ids = set(c.decision_id for c in pareto_front)

    assert len(pareto_front) > 0, "Pareto front should not be empty"

    # All priority recommendations MUST be members of the Pareto front
    for priority, rec in resp.recommendations.items():
        assert rec.candidate.decision_id in pareto_ids, (
            f"Recommendation for {priority} ({rec.candidate.decision_id}) is NOT in the Pareto front!"
        )
        print(f"Priority [{priority.upper():8s}]: {rec.candidate.vessel_name} via {rec.candidate.route_name} ({rec.candidate.cruising_speed_knots} kn, {rec.candidate.fuel_name})")

    print(f"\nTotal Pareto Frontier Size: {len(pareto_front)} distinct non-dominated operational solutions.")
    print("✓ TEST-M3-04 PASSED: All priority recommendations belong to the verified 4D Pareto set.")


def main():
    print("=======================================================")
    print("  STARTING MILESTONE 3 DETERMINISTIC VALIDATION SUITE  ")
    print("=======================================================")
    run_test_m3_01_synthetic_4d_pareto()
    run_test_m3_02_and_03_zero_error_rates()
    run_test_m3_04_backend_evaluation_integration()
    print("\n=======================================================")
    print("  ALL MILESTONE 3 DETERMINISTIC TESTS PASSED SUCCESSFULLY ")
    print("=======================================================")


if __name__ == "__main__":
    main()

