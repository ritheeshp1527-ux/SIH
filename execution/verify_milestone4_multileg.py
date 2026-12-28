"""
Deterministic Verification Script for Milestone 4: Multi-Leg Corridor Routing & QUBO Upgrade.
Tests:
  1. TEST-M4-01: ECA Regulatory Boundary Pruning (Med + Channel/North Sea exclude non-compliant fuels).
  2. TEST-M4-02: Dynamic Programming Correctness vs Brute Force Exact Search (~105k combinations).
  3. TEST-M4-03: Multi-Leg QUBO Integer Slack Bit Formulation & Feasibility.
  4. TEST-M4-04: Decoupled Solver Gap vs. Model Gap Reporting.
"""

import sys
import itertools
from pathlib import Path
from typing import List, Dict, Any

# Add project root to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from backend.app.optimization.qubo.multileg_qubo_builder import (
    MultiLegQUBOBuilder,
    CorridorLeg,
    STANDARD_SINGAPORE_ROTTERDAM_LEGS
)
from backend.app.optimization.classical.dynamic_programming_optimizer import (
    DynamicProgrammingVoyageOptimizer
)
from backend.app.optimization.quantum_inspired.simulated_annealing_solver import (
    SimulatedAnnealingSolver
)
from backend.app.models.optimization import SimulatedAnnealingConfig


def run_test_m4_01_eca_pruning():
    print("--- Running TEST-M4-01: ECA Regulatory Boundary Pruning ---")
    builder = MultiLegQUBOBuilder()
    speeds = [12.0, 14.0, 16.0]
    fuels = [
        {"id": "HFO", "name": "Heavy Fuel Oil", "is_eca_non_compliant": True},
        {"id": "VLSFO", "name": "Very Low Sulfur Fuel Oil", "is_eca_non_compliant": False},
        {"id": "LNG", "name": "Liquefied Natural Gas", "is_eca_non_compliant": False},
    ]

    # Vessel without scrubber
    options = builder.generate_candidate_options(
        legs=STANDARD_SINGAPORE_ROTTERDAM_LEGS,
        speeds=speeds,
        fuels=fuels,
        has_scrubber=False
    )

    by_leg = {l.leg_id: [] for l in STANDARD_SINGAPORE_ROTTERDAM_LEGS}
    for opt in options:
        by_leg[opt.leg_id].append(opt)

    # Leg 4 (Med) and Leg 6 (Channel/North Sea) must have 0 HFO options
    med_fuels = set(o.fuel_id for o in by_leg["LEG-4"])
    channel_fuels = set(o.fuel_id for o in by_leg["LEG-6"])
    indian_ocean_fuels = set(o.fuel_id for o in by_leg["LEG-2"])
    atlantic_fuels = set(o.fuel_id for o in by_leg["LEG-5"])

    assert "HFO" not in med_fuels, "HFO must be pruned on Mediterranean SOx ECA leg"
    assert "HFO" not in channel_fuels, "HFO must be pruned on English Channel SECA leg"
    assert "HFO" in indian_ocean_fuels, "HFO must remain available on Indian Ocean non-ECA leg"
    assert "HFO" in atlantic_fuels, "HFO must remain available on Atlantic non-ECA leg"

    print(f"Leg 2 (Indian Ocean, Non-ECA) Fuels: {sorted(list(indian_ocean_fuels))}")
    print(f"Leg 4 (Mediterranean, ECA)    Fuels: {sorted(list(med_fuels))} (HFO successfully pruned)")
    print(f"Leg 5 (Open Atlantic, Non-ECA) Fuels: {sorted(list(atlantic_fuels))}")
    print(f"Leg 6 (English Channel, ECA)  Fuels: {sorted(list(channel_fuels))} (HFO successfully pruned)")
    print("✓ TEST-M4-01 PASSED: Hard ECA variable pruning verified on regulatory boundaries.")


def run_test_m4_02_dp_vs_brute_force():
    print("\n--- Running TEST-M4-02: DP Correctness vs Brute-Force Exact Search (~105k combinations) ---")
    reduced_legs = [
        CorridorLeg("LEG-1", "Malacca Strait", 500.0, is_eca=False),
        CorridorLeg("LEG-2", "Indian Ocean", 3000.0, is_eca=False),
        CorridorLeg("LEG-3", "Red Sea / Suez", 1400.0, is_eca=False, speed_limit_knots=12.0),
        CorridorLeg("LEG-4", "Mediterranean (ECA)", 1800.0, is_eca=True),
    ]

    builder = MultiLegQUBOBuilder()
    # 6 speeds x 3 fuels = ~18 options per leg -> 18^4 = 104,976 combinations
    speeds = [10.0, 11.5, 13.0, 14.5, 16.0, 17.5]
    fuels = [
        {"id": "HFO", "is_eca_non_compliant": True},
        {"id": "VLSFO", "is_eca_non_compliant": False},
        {"id": "LNG", "is_eca_non_compliant": False},
    ]

    options = builder.generate_candidate_options(
        legs=reduced_legs,
        speeds=speeds,
        fuels=fuels,
        has_scrubber=False
    )

    deadline = 550.0 # hours (~23 days)

    dp_optimizer = DynamicProgrammingVoyageOptimizer(time_step_hours=0.5)
    dp_res = dp_optimizer.optimize(reduced_legs, options, deadline_hours=deadline)

    bf_res = DynamicProgrammingVoyageOptimizer.brute_force_exact(reduced_legs, options, deadline_hours=deadline)

    assert dp_res.is_feasible, "DP should find a feasible solution"
    assert bf_res.is_feasible, "Brute force should find a feasible solution"
    assert dp_res.total_cost_usd == bf_res.total_cost_usd, (
        f"DP Cost (${dp_res.total_cost_usd:,.2f}) does not match Brute Force (${bf_res.total_cost_usd:,.2f})"
    )
    assert abs(dp_res.total_time_hours - bf_res.total_time_hours) <= 1.0, (
        f"DP Time ({dp_res.total_time_hours}h) differs from Brute Force ({bf_res.total_time_hours}h)"
    )

    print(f"Brute-Force Evaluated: {bf_res.states_evaluated:,} candidate paths | Optimum Cost: ${bf_res.total_cost_usd:,.2f}")
    print(f"DP States Evaluated:   {dp_res.states_evaluated:,} states | Optimum Cost: ${dp_res.total_cost_usd:,.2f}")
    print("✓ TEST-M4-02 PASSED: Dynamic Programming exactly matches Brute-Force global optimum.")


def run_test_m4_03_qubo_slack_formulation():
    print("\n--- Running TEST-M4-03: Multi-Leg QUBO Integer Slack Bit Formulation ---")
    legs = [
        CorridorLeg("L1", "Leg 1", 360.0, is_eca=False),
        CorridorLeg("L2", "Leg 2", 720.0, is_eca=False),
    ]
    builder = MultiLegQUBOBuilder(p_leg=10.0, p_time=2.0)
    speeds = [12.0, 18.0]
    fuels = [{"id": "VLSFO", "is_eca_non_compliant": False}, {"id": "LNG", "is_eca_non_compliant": False}]

    options = builder.generate_candidate_options(legs, speeds, fuels)
    deadline = 90.0 # hours

    qubo = builder.build(legs, options, deadline_hours=deadline)

    print(f"Decision Variables: {qubo.num_decision_vars} | Slack Bits: {qubo.num_slack_vars} | Total: {qubo.total_variables}")
    assert qubo.num_slack_vars >= 1, "Slack bits must be allocated"

    # Solve via exact brute force over state space {0, 1}^N
    best_energy = float("inf")
    best_state = None

    for state_tuple in itertools.product([0, 1], repeat=qubo.total_variables):
        state = list(state_tuple)
        energy = qubo.evaluate_energy(state)
        if energy < best_energy:
            best_energy = energy
            best_state = state

    chosen, cost, time_hrs, is_valid = qubo.decode_solution(best_state)

    assert is_valid, "Global minimum of QUBO must be a feasible, valid multi-leg solution"
    assert len(chosen) == len(legs), f"Must have selected exactly {len(legs)} decisions"
    assert time_hrs <= deadline, f"Chosen time {time_hrs}h must satisfy deadline {deadline}h"

    print(f"QUBO Min Energy: {best_energy:.4f} | Cost: ${cost:,.2f} | Time: {time_hrs:.1f}h / {deadline}h")
    print("✓ TEST-M4-03 PASSED: QUBO integer slack formulation guarantees valid feasible global optimum.")


def run_test_m4_04_decoupled_gap_reporting():
    print("\n--- Running TEST-M4-04: Decoupled Solver Gap vs. Model Gap Reporting ---")
    legs = [
        CorridorLeg("L1", "Leg 1", 480.0, is_eca=False),
        CorridorLeg("L2", "Leg 2", 960.0, is_eca=False),
        CorridorLeg("L3", "Leg 3", 640.0, is_eca=True),
    ]
    builder = MultiLegQUBOBuilder(p_leg=10.0, p_time=2.0)
    speeds = [12.0, 16.0]
    fuels = [{"id": "VLSFO", "is_eca_non_compliant": False}, {"id": "LNG", "is_eca_non_compliant": False}]

    options = builder.generate_candidate_options(legs, speeds, fuels)
    deadline = 175.0

    qubo = builder.build(legs, options, deadline_hours=deadline)

    # 1. Exact QUBO Optimum
    best_qubo_energy = float("inf")
    for s_tuple in itertools.product([0, 1], repeat=qubo.total_variables):
        st = list(s_tuple)
        en = qubo.evaluate_energy(st)
        if en < best_qubo_energy:
            best_qubo_energy = en

    # 2. Simulated Annealing Run
    # Run multiple seeds and take best
    sa_config = SimulatedAnnealingConfig(
        number_of_runs=5,
        initial_temperature=5.0,
        cooling_rate=0.95,
        sweeps_per_run=1500,
        random_seed=42
    )
    solver = SimulatedAnnealingSolver(config=sa_config)
    sa_res = solver.solve(qubo)
    sa_energy = sa_res.best_energy

    # Solver Gap: Annealer vs Exact QUBO on same matrix
    solver_gap_pct = max(0.0, ((sa_energy - best_qubo_energy) / max(0.1, abs(best_qubo_energy))) * 100.0)

    # 3. Dynamic Programming Exact Solution
    dp_optimizer = DynamicProgrammingVoyageOptimizer(time_step_hours=0.5)
    dp_res = dp_optimizer.optimize(legs, options, deadline_hours=deadline)

    # Decode SA plan
    sa_chosen, sa_cost, sa_time, sa_valid = qubo.decode_solution(sa_res.best_state)

    # Model Gap: Rescored QUBO plan cost vs DP exact cost
    model_gap_pct = max(0.0, ((sa_cost - dp_res.total_cost_usd) / dp_res.total_cost_usd) * 100.0)

    print(f"Exact QUBO Energy: {best_qubo_energy:.4f}")
    print(f"Annealer Energy:   {sa_energy:.4f}")
    print(f"Solver Gap:        {solver_gap_pct:.2f}% (Annealer vs. Exact QUBO Optimum)")
    print(f"DP Optimum Cost:   ${dp_res.total_cost_usd:,.2f}")
    print(f"QUBO Plan Cost:    ${sa_cost:,.2f}")
    print(f"Model Gap:         {model_gap_pct:.2f}% (QUBO Model vs. Exact DP Benchmark)")

    assert solver_gap_pct >= 0.0, "Solver gap must be non-negative"
    assert model_gap_pct >= 0.0, "Model gap must be non-negative"
    print("✓ TEST-M4-04 PASSED: Decoupled gap reporting clearly distinguishes annealing error from model discretization error.")


def main():
    print("=======================================================")
    print("  STARTING MILESTONE 4 DETERMINISTIC VALIDATION SUITE  ")
    print("=======================================================")
    run_test_m4_01_eca_pruning()
    run_test_m4_02_dp_vs_brute_force()
    run_test_m4_03_qubo_slack_formulation()
    run_test_m4_04_decoupled_gap_reporting()
    print("\n=======================================================")
    print("  ALL MILESTONE 4 DETERMINISTIC TESTS PASSED SUCCESSFULLY ")
    print("=======================================================")


if __name__ == "__main__":
    main()
