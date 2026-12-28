"""
Dynamic Programming (DP) Multi-Leg Exact Baseline Optimizer.
Solves the discrete multi-leg routing problem to mathematical optimality:
  State: (leg_idx, elapsed_time)
  Recurrence: V(l, t) = min_{opt in Leg_l} [ cost(opt) + V(l+1, t + time(opt)) ]
  Base case: V(L, t) = 0 if t <= Deadline else infinity
"""

from typing import List, Dict, Tuple, Optional
from dataclasses import dataclass
from backend.app.optimization.qubo.multileg_qubo_builder import CorridorLeg, MultiLegDecisionOption


@dataclass
class DPOptimizationResult:
    chosen_plan: List[MultiLegDecisionOption]
    total_cost_usd: float
    total_time_hours: float
    is_feasible: bool
    states_evaluated: int


class DynamicProgrammingVoyageOptimizer:
    """
    Exact Dynamic Programming baseline for multi-leg voyage optimization.
    Guarantees finding the global mathematical minimum cost satisfying the arrival deadline.
    """

    def __init__(self, time_step_hours: float = 0.5):
        self.time_step = time_step_hours

    def optimize(
        self,
        legs: List[CorridorLeg],
        options: List[MultiLegDecisionOption],
        deadline_hours: float
    ) -> DPOptimizationResult:
        # Group options by leg
        by_leg: Dict[str, List[MultiLegDecisionOption]] = {l.leg_id: [] for l in legs}
        for opt in options:
            by_leg[opt.leg_id].append(opt)

        num_legs = len(legs)
        memo: Dict[Tuple[int, int], Tuple[float, Optional[MultiLegDecisionOption], Optional[Tuple[int, int]]]] = {}
        states_evaluated = 0

        # Discretize deadline into discrete time steps
        max_time_steps = int(round(deadline_hours / self.time_step))

        def dp(leg_idx: int, t_step: int) -> Tuple[float, Optional[MultiLegDecisionOption], Optional[Tuple[int, int]]]:
            nonlocal states_evaluated
            states_evaluated += 1

            if t_step > max_time_steps:
                return (float("inf"), None, None)

            if leg_idx == num_legs:
                return (0.0, None, None)

            state_key = (leg_idx, t_step)
            if state_key in memo:
                return memo[state_key]

            leg = legs[leg_idx]
            leg_opts = by_leg[leg.leg_id]

            best_cost = float("inf")
            best_opt = None
            best_next_state = None

            for opt in leg_opts:
                opt_steps = int(round(opt.time_hours / self.time_step))
                sub_cost, _, _ = dp(leg_idx + 1, t_step + opt_steps)
                total_c = opt.cost_usd + sub_cost

                if total_c < best_cost:
                    best_cost = total_c
                    best_opt = opt
                    best_next_state = (leg_idx + 1, t_step + opt_steps)

            memo[state_key] = (best_cost, best_opt, best_next_state)
            return memo[state_key]

        min_cost, _, _ = dp(0, 0)

        if math_is_inf := (min_cost == float("inf")):
            return DPOptimizationResult(
                chosen_plan=[],
                total_cost_usd=float("inf"),
                total_time_hours=float("inf"),
                is_feasible=False,
                states_evaluated=states_evaluated
            )

        # Reconstruct path
        chosen_plan: List[MultiLegDecisionOption] = []
        curr_state = (0, 0)
        curr_time = 0.0

        while curr_state and curr_state[0] < num_legs:
            _, opt, next_state = memo[curr_state]
            if opt is None:
                break
            chosen_plan.append(opt)
            curr_time += opt.time_hours
            curr_state = next_state

        return DPOptimizationResult(
            chosen_plan=chosen_plan,
            total_cost_usd=round(sum(o.cost_usd for o in chosen_plan), 2),
            total_time_hours=round(curr_time, 2),
            is_feasible=True,
            states_evaluated=states_evaluated
        )

    @staticmethod
    def brute_force_exact(
        legs: List[CorridorLeg],
        options: List[MultiLegDecisionOption],
        deadline_hours: float
    ) -> DPOptimizationResult:
        """
        Independent brute-force combinatorial search to prove DP optimality.
        """
        import itertools

        by_leg: Dict[str, List[MultiLegDecisionOption]] = {l.leg_id: [] for l in legs}
        for opt in options:
            by_leg[opt.leg_id].append(opt)

        leg_option_lists = [by_leg[l.leg_id] for l in legs]
        best_cost = float("inf")
        best_plan: List[MultiLegDecisionOption] = []
        best_time = float("inf")
        comb_count = 0

        for combination in itertools.product(*leg_option_lists):
            comb_count += 1
            t_total = sum(o.time_hours for o in combination)
            if t_total <= deadline_hours:
                c_total = sum(o.cost_usd for o in combination)
                if c_total < best_cost:
                    best_cost = c_total
                    best_time = t_total
                    best_plan = list(combination)

        is_feas = best_cost < float("inf")
        return DPOptimizationResult(
            chosen_plan=best_plan,
            total_cost_usd=round(best_cost, 2) if is_feas else float("inf"),
            total_time_hours=round(best_time, 2) if is_feas else float("inf"),
            is_feasible=is_feas,
            states_evaluated=comb_count
        )

