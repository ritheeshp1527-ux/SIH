"""
Deterministic Verification: Any-Ship Onboarding & End-to-End Feasibility
========================================================================
Tests:
  1. POST /api/v1/fuel/vessels registers a user-defined ship with custom DWT, speed envelope, hire rate, and fuels.
  2. Custom ship persists across fresh FuelIntelligenceService instances.
  3. Custom ship runs cleanly through Classical Optimization (/api/v1/optimization/classical) and Multi-Leg QUBO (/api/v1/optimization/multileg).
  4. DELETE /api/v1/fuel/vessels/{id} cleans up custom ships while protecting built-in reference vessels.
"""

import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi.testclient import TestClient
from backend.app.main import app
from backend.app.services.fuel_intelligence_service import FuelIntelligenceService


def main():
    print("================================================================================")
    print("   GREENFLEET AI — ANY-SHIP ONBOARDING & FEASIBILITY VERIFICATION              ")
    print("================================================================================")

    client = TestClient(app)
    test_id = "VES-CUST-TEST99"

    # Clean up if leftover from an interrupted run
    client.delete(f"/api/v1/fuel/vessels/{test_id}")

    # 1. Register custom ship
    payload = {
        "id": test_id,
        "name": "MV Custom Verification Carrier",
        "type": "Panamax Bulk Carrier",
        "imo": "IMO 9900123",
        "capacity_tonnes": 78000.0,
        "min_speed_knots": 9.5,
        "max_speed_knots": 17.5,
        "engine_power_kw": 16500.0,
        "fuel_options": ["VLSFO", "MGO"],
        "design_draft_m": 13.6,
        "charter_hire_usd_day": 21000.0,
        "aux_fuel_tonnes_day": 2.6,
    }
    resp = client.post("/api/v1/fuel/vessels", json=payload)
    assert resp.status_code == 201, f"Expected 201, got {resp.status_code}: {resp.text}"
    created = resp.json()
    assert created["id"] == test_id
    assert created["is_custom"] is True
    print(f"  [PASS] Registered custom ship: {created['name']} ({created['id']})")

    try:
        # 2. Verify persistence in a brand-new FuelIntelligenceService instance
        fresh_service = FuelIntelligenceService()
        loaded = fresh_service.get_vessel_by_id(test_id)
        assert loaded is not None, "Custom ship did not persist across service instances"
        assert loaded.charter_hire_usd_day == 21000.0
        print("  [PASS] Custom ship persisted and loaded in fresh FuelIntelligenceService.")

        # 3. Run Classical Optimization exclusively on the custom ship
        dep = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        deadline = dep + timedelta(days=30)
        opt_req = {
            "source_port_id": "PORT-SG",
            "destination_port_id": "PORT-RTM",
            "cargo_weight_tonnes": 60000.0,
            "departure_datetime": dep.isoformat(),
            "deadline_datetime": deadline.isoformat(),
            "vessel_ids": [test_id],
            "speed_grid_step_knots": 1.0,
            "currency": "USD",
        }
        opt_resp = client.post("/api/v1/optimization/classical", json=opt_req)
        assert opt_resp.status_code == 200, f"Classical opt failed: {opt_resp.text}"
        opt_data = opt_resp.json()
        best = opt_data["cost_efficient"]["global_best"]
        assert best is not None and best["vessel_id"] == test_id
        print(
            f"  [PASS] Classical Optimization feasible for custom ship: "
            f"Speed {best['cruising_speed_knots']} kn, Fuel {best['fuel_id']}, "
            f"Cost ${best['total_voyage_cost_usd']:,.2f}"
        )

        # 4. Run Multi-Leg Optimization on the custom ship
        ml_resp = client.post(
            "/api/v1/optimization/multileg",
            json={"vessel_id": test_id, "cargo_weight_tonnes": 60000.0, "deadline_hours": 650.0},
        )
        assert ml_resp.status_code == 200, f"Multi-leg opt failed: {ml_resp.text}"
        ml_data = ml_resp.json()
        assert ml_data["vessel_id"] == test_id
        assert ml_data["eca_compliance_verified"] is True
        print(f"  [PASS] Multi-Leg QUBO Optimization feasible for custom ship: ${ml_data['total_cost_usd']:,.2f}")

        # 5. Built-in vessel protection
        del_builtin = client.delete("/api/v1/fuel/vessels/VES-001")
        assert del_builtin.status_code == 400, f"Expected 400 protecting built-in VES-001, got {del_builtin.status_code}"
        print("  [PASS] Built-in reference vessel deletion properly blocked (HTTP 400).")
    finally:
        # 6. Cleanup custom test ship
        del_resp = client.delete(f"/api/v1/fuel/vessels/{test_id}")
        assert del_resp.status_code == 200, f"Cleanup failed: {del_resp.text}"
        print(f"  [PASS] Cleaned up custom test ship {test_id}.")

    print("================================================================================")
    print("   ALL ANY-SHIP ONBOARDING VERIFICATION CHECKS PASSED                           ")
    print("================================================================================")


if __name__ == "__main__":
    main()
