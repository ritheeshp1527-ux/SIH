"""
Verification Script for Milestone 1: Commercial Cost Function & Physics Calibration.
Layer 3 Execution tool mapped to directives/phase1_cost_model_and_physics.md.

Performs:
1. TEST-M1-01: Analytic V* validation. Tests optimizer against theoretical V*(k, h, P, F_aux).
2. TEST-M1-02: Zero-Hire Fallback (h = 0). Optimizer collapses to slowest feasible speed.
3. TEST-M1-03: Auxiliary Load Isolation. 8 kn vs 14 kn over 8,400 NM directly verified.
4. TEST-M1-04: Current Vector Sign Check (Following vs. Opposing).
"""

import sys
import math
from datetime import datetime, timezone, timedelta
from pathlib import Path

# Add project root to sys.path
PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

from backend.app.models.vessel import Vessel
from backend.app.models.fuel import Fuel
from backend.app.models.maritime_network import Port, MaritimeRoute, RouteSegment
from backend.app.services.voyage_evaluation_service import VoyageEvaluationService
from backend.app.services.fuel_intelligence_service import FuelIntelligenceService
from backend.app.services.demo.demo_route_provider import DemoRouteProvider


def test_m1_03_aux_load_isolation():
    """Verify auxiliary fuel scales with voyage duration (d/V) regardless of speed envelope."""
    print("\n--- Running TEST-M1-03: Auxiliary Load Isolation ---")
    vessel = Vessel(
        id="VES-TEST",
        name="Test Vessel",
        type="Container",
        capacity_tonnes=100000.0,
        min_speed_knots=5.0,
        max_speed_knots=25.0,
        fuel_options=["VLSFO"],
        charter_hire_usd_day=45000.0,
        aux_fuel_tonnes_day=4.0  # 4 MT/day = 0.1667 MT/hr
    )
    dist_nm = 8400.0

    # At 8 knots: 8400 / 8 = 1050 hours -> 1050 * (4 / 24) = 175 MT
    time_8kn = dist_nm / 8.0
    aux_8kn = vessel.hourly_aux_fuel * time_8kn

    # At 14 knots: 8400 / 14 = 600 hours -> 600 * (4 / 24) = 100 MT
    time_14kn = dist_nm / 14.0
    aux_14kn = vessel.hourly_aux_fuel * time_14kn

    print(f"8 kn Transit: {time_8kn:.1f} hrs | Aux Fuel: {aux_8kn:.2f} MT")
    print(f"14 kn Transit: {time_14kn:.1f} hrs | Aux Fuel: {aux_14kn:.2f} MT")

    assert abs(aux_8kn - 175.0) < 1e-4, f"Expected 175.0 MT at 8 kn, got {aux_8kn}"
    assert abs(aux_14kn - 100.0) < 1e-4, f"Expected 100.0 MT at 14 kn, got {aux_14kn}"
    assert aux_8kn > aux_14kn, "Aux fuel must be higher for slower transit due to prolonged sea days."
    print("✓ TEST-M1-03 PASSED: Auxiliary fuel correctly penalizes slow transit duration.")


def test_m1_01_and_02_analytic_v_star():
    """Verify that discrete optimizer selects within 0.5 kn of theoretical V*, and h=0 collapses to slowest."""
    print("\n--- Running TEST-M1-01 & TEST-M1-02: Analytic V* & Zero-Hire Fallback ---")
    eval_service = VoyageEvaluationService()
    fuel_service = FuelIntelligenceService()
    route_provider = DemoRouteProvider()

    vessel = fuel_service.get_vessel_by_id("VES-001") # Neo-Panamax Container
    fuel = fuel_service.get_fuel_by_id("VLSFO")
    origin_port = route_provider.get_port_by_id("PORT-SG")
    dest_port = route_provider.get_port_by_id("PORT-RTM")
    route = route_provider.get_maritime_route_by_id("RT-SG-RTM-SUEZ")

    dep_dt = datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc)
    # Long deadline (45 days) so speed is entirely chosen by economics, not deadline
    deadline_dt = dep_dt + timedelta(days=45)

    # 1. Grid search over speeds [10.0 ... 22.0] with step 0.5 kn
    speeds = [10.0 + 0.5 * i for i in range(25)]
    costs = []

    for spd in speeds:
        cand, _ = eval_service.evaluate_candidate(
            vessel=vessel,
            route=route,
            fuel=fuel,
            speed_knots=spd,
            cargo_weight_tonnes=60000.0,
            departure_datetime=dep_dt,
            deadline_datetime=deadline_dt,
            origin_port=origin_port,
            destination_port=dest_port
        )
        if cand.is_feasible:
            costs.append((spd, cand.total_voyage_cost_usd, cand.fuel_cost_usd, cand.charter_hire_cost_usd))

    best_speed, best_cost, b_fuel, b_hire = min(costs, key=lambda x: x[1])
    print(f"Commercial Grid Optimum: {best_speed:.1f} knots | Total: ${best_cost:,.2f} (Fuel: ${b_fuel:,.2f}, Hire: ${b_hire:,.2f})")

    # 2. Derive vessel k from baseline calm consumption at 18.0 kn
    # k = Daily_Fuel / (24 * V^3)
    _, _, calm_fuel, _ = eval_service.fuel_model.calculate_consumption_breakdown(
        vessel=vessel,
        fuel=fuel,
        distance_nm=route.total_distance_nm,
        speed_knots=18.0,
        cargo_weight_tonnes=60000.0,
        sea_state=2
    )
    # Total propulsion fuel for voyage of d at V: F = k * d * V^2
    # k = calm_fuel / (route.total_distance_nm * (18.0 ** 2))
    k_derived = calm_fuel / (route.total_distance_nm * (18.0 ** 2))

    P = fuel.price_per_tonne
    h = vessel.hourly_hire_rate
    F_aux_hr = vessel.hourly_aux_fuel

    v_star_analytic = ((h + F_aux_hr * P) / (2.0 * k_derived * P)) ** (1.0 / 3.0)
    print(f"Analytic Calm-Water V*: {v_star_analytic:.2f} knots (Derived k = {k_derived:.6e}, h = ${h:.2f}/hr)")

    # Assert optimizer lands within 0.5 kn of analytic V* (or clipped to min speed)
    expected_v = max(vessel.min_speed_knots, min(vessel.max_speed_knots, v_star_analytic))
    speed_diff = abs(best_speed - expected_v)
    assert speed_diff <= 0.51, f"Optimizer speed ({best_speed}) diverged from expected analytic V* ({expected_v:.2f}) by {speed_diff:.2f} kn"
    print("✓ TEST-M1-01 PASSED: Commercial optimizer identifies interior economic cruising optimum V*.")

    # 3. Test Zero-Hire Fallback: If h = 0 and aux = 0, slowest speed should win
    vessel_zero_hire = vessel.model_copy(update={"charter_hire_usd_day": 0.0, "aux_fuel_tonnes_day": 0.0})
    costs_zero = []
    for spd in speeds:
        c_zero, _ = eval_service.evaluate_candidate(
            vessel=vessel_zero_hire,
            route=route,
            fuel=fuel,
            speed_knots=spd,
            cargo_weight_tonnes=60000.0,
            departure_datetime=dep_dt,
            deadline_datetime=deadline_dt,
            origin_port=origin_port,
            destination_port=dest_port
        )
        if c_zero.is_feasible:
            costs_zero.append((spd, c_zero.total_voyage_cost_usd))

    best_zero_speed, _ = min(costs_zero, key=lambda x: x[1])
    print(f"Zero-Hire Optimum Speed: {best_zero_speed:.1f} knots (Min Speed: {vessel.min_speed_knots:.1f} knots)")
    assert best_zero_speed == vessel.min_speed_knots, "Without hire costs, optimizer must select the slowest permitted speed."
    print("✓ TEST-M1-02 PASSED: Zero-hire rate correctly falls back to slowest speed satisfying deadline.")


def test_m1_04_current_vector_sign():
    """Verify following current increases SOG and reduces voyage time/fuel vs opposing current."""
    print("\n--- Running TEST-M1-04: Current Vector Sign Alignment ---")
    from backend.app.services.route_environmental_assessment_service import RouteEnvironmentalAssessmentService
    from backend.app.models.weather_intelligence import RouteEnvironmentalAssessmentRequest, SegmentEnvironmentalCondition
    from backend.app.services.demo.demo_weather_provider import DemoWeatherProvider
    from backend.app.models.maritime_network import RouteSegment

    route_provider = DemoRouteProvider()
    fuel_service = FuelIntelligenceService()
    weather_service = RouteEnvironmentalAssessmentService()

    vessel = fuel_service.get_vessel_by_id("VES-001")

    # Single segment eastward course: Bearing 090 degrees, 1000 NM
    seg_follow = RouteSegment(
        id="SEG-FOLLOW",
        from_node="TEST_A",
        to_node="TEST_B",
        distance_nm=1000.0,
        notes="Eastward Test Track (Bearing 090)"
    )

    # 1. Following Current: Current heading 090 at 2.0 knots
    cond_follow = SegmentEnvironmentalCondition(
        segment_id="SEG-FOLLOW",
        segment_name="Following Current",
        wind_speed_knots=0.0,
        significant_wave_height_m=0.5,
        sea_state=1,
        ocean_current_speed_knots=2.0,
        along_track_current_knots=2.0, # Assisting
        visibility_nm=10.0,
        storm_flag=False,
        weather_risk_level="LOW"
    )
    DemoWeatherProvider.register_dynamic_segment_condition(cond_follow)

    test_route_follow = MaritimeRoute(
        id="RT-TEST-FOLLOW",
        name="Following Route",
        origin_port_id="TEST_A",
        destination_port_id="TEST_B",
        waypoint_ids=["WP-A", "WP-B"],
        waypoints=[],
        segment_ids=["SEG-FOLLOW"],
        segments=[seg_follow],
        total_distance_nm=1000.0,
        estimated_transit_hours=100.0,
        estimated_transit_days=4.0,
        route_cost=0.0,
        restrictions=[],
        feasibility_status="feasible",
        infeasibility_reasons=[]
    )
    route_provider._maritime_routes["RT-TEST-FOLLOW"] = test_route_follow
    weather_service.route_provider = route_provider

    req_follow = RouteEnvironmentalAssessmentRequest(
        route_id="RT-TEST-FOLLOW",
        vessel_id="VES-001",
        speed_knots=14.0
    )
    res_follow = weather_service.assess_route(req_follow)

    # 2. Opposing Current: Current heading 270 (opposing) at 2.0 knots
    seg_oppose = RouteSegment(
        id="SEG-OPPOSE",
        from_node="TEST_A",
        to_node="TEST_B",
        distance_nm=1000.0,
        notes="Eastward Test Track with Opposing Current"
    )
    cond_oppose = SegmentEnvironmentalCondition(
        segment_id="SEG-OPPOSE",
        segment_name="Opposing Current",
        wind_speed_knots=0.0,
        significant_wave_height_m=0.5,
        sea_state=1,
        ocean_current_speed_knots=2.0,
        along_track_current_knots=-2.0, # Opposing
        visibility_nm=10.0,
        storm_flag=False,
        weather_risk_level="LOW"
    )
    DemoWeatherProvider.register_dynamic_segment_condition(cond_oppose)

    test_route_oppose = MaritimeRoute(
        id="RT-TEST-OPPOSE",
        name="Opposing Route",
        origin_port_id="TEST_A",
        destination_port_id="TEST_B",
        waypoint_ids=["WP-A", "WP-B"],
        waypoints=[],
        segment_ids=["SEG-OPPOSE"],
        segments=[seg_oppose],
        total_distance_nm=1000.0,
        estimated_transit_hours=100.0,
        estimated_transit_days=4.0,
        route_cost=0.0,
        restrictions=[],
        feasibility_status="feasible",
        infeasibility_reasons=[]
    )
    route_provider._maritime_routes["RT-TEST-OPPOSE"] = test_route_oppose

    req_oppose = RouteEnvironmentalAssessmentRequest(
        route_id="RT-TEST-OPPOSE",
        vessel_id="VES-001",
        speed_knots=14.0
    )
    res_oppose = weather_service.assess_route(req_oppose)

    time_follow = res_follow.weather_adjusted_travel_time_hours
    time_oppose = res_oppose.weather_adjusted_travel_time_hours

    print(f"Following Current Transit: {time_follow:.2f} hrs (SOG = 14 + 2 = 16 kn)")
    print(f"Opposing Current Transit:  {time_oppose:.2f} hrs (SOG = 14 - 2 = 12 kn)")

    assert time_follow < time_oppose, "Following current must yield strictly shorter transit duration than opposing current."
    assert abs(time_follow - (1000.0 / 16.0)) < 0.2
    assert abs(time_oppose - (1000.0 / 12.0)) < 0.2
    print("✓ TEST-M1-04 PASSED: Following and opposing current vector signs are verified.")


if __name__ == "__main__":
    test_m1_03_aux_load_isolation()
    test_m1_01_and_02_analytic_v_star()
    test_m1_04_current_vector_sign()
    print("\n=======================================================")
    print("  ALL MILESTONE 1 DETERMINISTIC TESTS PASSED SUCCESSFULLY ")
    print("=======================================================")

