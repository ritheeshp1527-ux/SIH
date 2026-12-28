"""
Multi-Leg Corridor QUBO Builder.
Implements:
  1. Multi-leg passage corridor with IMO ECA regulatory boundary segmentation.
  2. Hard variable pruning for ECA non-compliant fuels (Med + English Channel/North Sea).
  3. Single global cost scale normalization.
  4. Global deadline penalty with integer slack bits and D-scaled time residuals.
  5. Decoupled Solver Gap vs. Model Gap evaluations.
"""

import math
from dataclasses import dataclass, field
from typing import List, Dict, Tuple, Optional, Any


@dataclass
class CorridorLeg:
    leg_id: str
    name: str
    distance_nm: float
    is_eca: bool
    speed_limit_knots: Optional[float] = None


# Canonical Singapore to Rotterdam 6-Leg Corridor
STANDARD_SINGAPORE_ROTTERDAM_LEGS: List[CorridorLeg] = [
    CorridorLeg("LEG-1", "Singapore Strait & Malacca", 520.0, is_eca=False, speed_limit_knots=15.0),
    CorridorLeg("LEG-2", "Indian Ocean & Arabian Sea", 3350.0, is_eca=False),
    CorridorLeg("LEG-3", "Red Sea & Suez Canal Transit", 1450.0, is_eca=False, speed_limit_knots=8.5),
    CorridorLeg("LEG-4", "Mediterranean Sea (SOx ECA)", 1920.0, is_eca=True),      # ECA effective 1 May 2025
    CorridorLeg("LEG-5", "Open Atlantic & Biscay", 850.0, is_eca=False),
    CorridorLeg("LEG-6", "English Channel & North Sea (SECA)", 350.0, is_eca=True), # North Sea SECA
]


@dataclass
class MultiLegDecisionOption:
    leg_id: str
    speed_knots: float
    fuel_id: str
    fuel_name: str
    cost_usd: float
    time_hours: float
    fuel_tonnes: float
    ghg_tonnes: float


@dataclass
class MultiLegQUBOModel:
    variable_names: List[str]
    num_decision_vars: int
    num_slack_vars: int
    linear_coefficients: Dict[int, float]
    quadratic_coefficients: Dict[Tuple[int, int], float]
    constant_offset: float
    deadline_hours: float
    global_cost_min: float
    global_cost_max: float
    p_leg: float
    p_time: float
    decisions_by_var_idx: Dict[int, MultiLegDecisionOption]
    legs: List[CorridorLeg]

    @property
    def total_variables(self) -> int:
        return len(self.variable_names)

    @property
    def num_variables(self) -> int:
        return len(self.variable_names)

    def evaluate_delta_energy(self, state: List[int], flip_idx: int) -> float:
        """
        O(N) delta-energy evaluation for fast Simulated Annealing steps.
        """
        k = flip_idx
        delta_x = 1 - 2 * state[k]
        q_kk = self.linear_coefficients.get(k, 0.0)
        coupling_sum = 0.0
        for j in range(self.total_variables):
            if j == k or state[j] == 0:
                continue
            pair = (min(k, j), max(k, j))
            coupling_sum += self.quadratic_coefficients.get(pair, 0.0)
        return delta_x * (q_kk + coupling_sum)

    def evaluate_energy(self, state: List[int]) -> float:
        """
        Exact energy evaluation H(x, s) = x^T Q x + constant_offset
        """
        if len(state) != self.total_variables:
            raise ValueError(f"State size {len(state)} does not match {self.total_variables}")

        energy = sum(self.linear_coefficients.get(i, 0.0) for i, b in enumerate(state) if b)
        for (i, j), coeff in self.quadratic_coefficients.items():
            if state[i] and state[j]:
                energy += coeff
        return energy + self.constant_offset

    def decode_solution(self, state: List[int]) -> Tuple[List[MultiLegDecisionOption], float, float, bool]:
        """
        Decodes a binary state vector into chosen decisions per leg.
        Returns: (chosen_decisions, total_cost, total_time, is_valid_and_feasible)
        """
        chosen_by_leg: Dict[str, List[MultiLegDecisionOption]] = {l.leg_id: [] for l in self.legs}
        for i in range(self.num_decision_vars):
            if state[i]:
                dec = self.decisions_by_var_idx[i]
                chosen_by_leg[dec.leg_id].append(dec)

        # Validity check: exactly one option selected per leg
        has_one_per_leg = all(len(opts) == 1 for opts in chosen_by_leg.values())

        chosen_list = [opts[0] for opts in chosen_by_leg.values() if len(opts) == 1]
        total_cost = sum(d.cost_usd for d in chosen_list)
        total_time = sum(d.time_hours for d in chosen_list)
        is_deadline_met = total_time <= self.deadline_hours

        return (
            chosen_list,
            total_cost,
            total_time,
            has_one_per_leg and is_deadline_met
        )


class MultiLegQUBOBuilder:
    """
    Constructs multi-leg corridor QUBO matrices with hard variable pruning and scaled slack penalties.
    """

    def __init__(self, p_leg: float = 10.0, p_time: float = 2.0):
        self.p_leg = p_leg
        self.p_time = p_time

    def generate_candidate_options(
        self,
        legs: List[CorridorLeg],
        speeds: List[float],
        fuels: List[Dict[str, Any]],
        has_scrubber: bool = False,
        fuel_price_override: Optional[Dict[str, float]] = None
    ) -> List[MultiLegDecisionOption]:
        """
        Generates feasible speed/fuel options for each corridor leg.
        Applies HARD ECA PRUNING for non-compliant fuels on ECA legs.
        """
        options: List[MultiLegDecisionOption] = []
        prices = fuel_price_override or {"HFO": 550.0, "VLSFO": 650.0, "MDO": 850.0, "LNG": 750.0, "BIO-LNG": 1100.0}

        for leg in legs:
            valid_speeds = [s for s in speeds if not leg.speed_limit_knots or s <= leg.speed_limit_knots]
            if not valid_speeds:
                valid_speeds = [leg.speed_limit_knots or 12.0]

            for s in valid_speeds:
                for f in fuels:
                    fid = f["id"]
                    is_eca_non_compliant = f.get("is_eca_non_compliant", False) or (fid == "HFO" and not has_scrubber)

                    # HARD PRUNING: omit non-compliant fuel on ECA legs completely
                    if leg.is_eca and is_eca_non_compliant:
                        continue

                    # Transit time (integer hours for exact slack-bit balance)
                    t_hrs = float(round(leg.distance_nm / s))
                    k = 8.57e-4 # neo-Panamax container calibration
                    p = prices.get(fid, 650.0)
                    h = 1875.0  # $45,000 / 24 hrs
                    aux_hourly = 4.5 / 24.0 # MT/hr

                    propulsion_fuel = k * leg.distance_nm * (s ** 2)
                    aux_fuel = aux_hourly * t_hrs
                    total_fuel = propulsion_fuel + aux_fuel

                    fuel_cost = total_fuel * p
                    hire_cost = h * t_hrs
                    tolls = 180000.0 if "Suez" in leg.name else 0.0
                    cost = fuel_cost + hire_cost + tolls

                    ghg_factor = f.get("ghg_factor", 3.114)
                    ghg = total_fuel * ghg_factor

                    options.append(
                        MultiLegDecisionOption(
                            leg_id=leg.leg_id,
                            speed_knots=round(s, 2),
                            fuel_id=fid,
                            fuel_name=f.get("name", fid),
                            cost_usd=round(cost, 2),
                            time_hours=t_hrs,
                            fuel_tonnes=round(total_fuel, 2),
                            ghg_tonnes=round(ghg, 2)
                        )
                    )

        return options

    def build(
        self,
        legs: List[CorridorLeg],
        options: List[MultiLegDecisionOption],
        deadline_hours: float
    ) -> MultiLegQUBOModel:
        """
        Builds the global-normalized multi-leg QUBO matrix with integer slack variables.
        """
        # Group options by leg
        by_leg: Dict[str, List[MultiLegDecisionOption]] = {l.leg_id: [] for l in legs}
        for opt in options:
            by_leg[opt.leg_id].append(opt)

        for l in legs:
            if not by_leg[l.leg_id]:
                raise ValueError(f"No compliant decision options available for leg {l.leg_id} ({l.name}).")

        # 1. Global Cost Bounds (sum over legs)
        min_cost_by_leg = {l.leg_id: min(o.cost_usd for o in by_leg[l.leg_id]) for l in legs}
        max_cost_by_leg = {l.leg_id: max(o.cost_usd for o in by_leg[l.leg_id]) for l in legs}
        min_time_by_leg = {l.leg_id: min(o.time_hours for o in by_leg[l.leg_id]) for l in legs}

        global_c_min = sum(min_cost_by_leg.values())
        global_c_max = sum(max_cost_by_leg.values())
        cost_scale = max(1.0, global_c_max - global_c_min)

        t_min_total = sum(min_time_by_leg.values())
        if t_min_total > deadline_hours:
            raise ValueError(f"Deadline {deadline_hours}h is infeasible (minimum possible transit is {t_min_total:.1f}h).")

        max_slack = math.ceil(deadline_hours - t_min_total)
        num_slack_bits = max(1, math.ceil(math.log2(max_slack + 1)))

        # 2. Variable Index Mapping
        var_names: List[str] = []
        decisions_by_idx: Dict[int, MultiLegDecisionOption] = {}
        leg_indices: Dict[str, List[int]] = {l.leg_id: [] for l in legs}

        idx = 0
        for opt in options:
            var_names.append(f"x_{opt.leg_id}_{opt.speed_knots}kn_{opt.fuel_id}")
            decisions_by_idx[idx] = opt
            leg_indices[opt.leg_id].append(idx)
            idx += 1

        num_decision_vars = idx

        # Slack bit variables
        slack_indices: List[int] = []
        for b in range(num_slack_bits):
            var_names.append(f"s_slack_2^{b}")
            slack_indices.append(idx)
            idx += 1

        num_total_vars = idx

        # 3. Formulate Coefficients
        linear: Dict[int, float] = {i: 0.0 for i in range(num_total_vars)}
        quadratic: Dict[Tuple[int, int], float] = {}

        # Objective term: normalized cost
        for i in range(num_decision_vars):
            dec = decisions_by_idx[i]
            linear[i] += (dec.cost_usd - min_cost_by_leg[dec.leg_id]) / cost_scale

        # Leg one-hot constraints: P_leg * (sum_j x_{l,j} - 1)^2
        # = P_leg * [ sum_j x_{l,j} + 2 sum_{j < k} x_{l,j} x_{l,k} - 2 sum_j x_{l,j} + 1 ]
        # = P_leg * [ - sum_j x_{l,j} + 2 sum_{j < k} x_{l,j} x_{l,k} + 1 ]
        for leg_id, indices in leg_indices.items():
            for i in indices:
                linear[i] -= self.p_leg
            for a_idx in range(len(indices)):
                for b_idx in range(a_idx + 1, len(indices)):
                    i = indices[a_idx]
                    j = indices[b_idx]
                    quadratic[(min(i, j), max(i, j))] = quadratic.get((min(i, j), max(i, j)), 0.0) + 2.0 * self.p_leg

        # Deadline constraint with integer slack:
        # P_time * [ (sum_i t_i/D * x_i + sum_b 2^b/D * s_b - 1)^2 ]
        # Let tau_i = t_i / D, sigma_b = 2^b / D
        d_val = deadline_hours
        tau = {i: decisions_by_idx[i].time_hours / d_val for i in range(num_decision_vars)}
        sigma = {b_idx: (2 ** b) / d_val for b, b_idx in enumerate(slack_indices)}

        all_time_weights = {**tau, **sigma}
        all_time_indices = list(range(num_total_vars))

        # Linear time penalty: (w_k^2 - 2 w_k) * P_time
        for k, w_k in all_time_weights.items():
            linear[k] += self.p_time * (w_k ** 2 - 2.0 * w_k)

        # Quadratic cross terms: 2 * w_k * w_m * P_time
        for a_pos in range(len(all_time_indices)):
            for b_pos in range(a_pos + 1, len(all_time_indices)):
                k = all_time_indices[a_pos]
                m = all_time_indices[b_pos]
                w_k = all_time_weights[k]
                w_m = all_time_weights[m]
                coeff = 2.0 * self.p_time * w_k * w_m
                quadratic[(k, m)] = quadratic.get((k, m), 0.0) + coeff

        # Constant offset: L * P_leg + P_time
        offset = len(legs) * self.p_leg + self.p_time

        return MultiLegQUBOModel(
            variable_names=var_names,
            num_decision_vars=num_decision_vars,
            num_slack_vars=num_slack_bits,
            linear_coefficients=linear,
            quadratic_coefficients=quadratic,
            constant_offset=offset,
            deadline_hours=deadline_hours,
            global_cost_min=global_c_min,
            global_cost_max=global_c_max,
            p_leg=self.p_leg,
            p_time=self.p_time,
            decisions_by_var_idx=decisions_by_idx,
            legs=legs
        )
