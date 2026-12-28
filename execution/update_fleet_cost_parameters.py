"""
Deterministic execution script to update fleet data files with charter hire rates
and auxiliary fuel loads.
Part of Layer 3 Execution under directives/phase1_cost_model_and_physics.md.
"""

import json
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

FLEET_CSV = BASE_DIR / "backend" / "app" / "data" / "external" / "fleet_reference.csv"
FLEET_JSON = BASE_DIR / "backend" / "app" / "data" / "demo" / "demo_vessels.json"

HIRE_RATES = {
    "VES-001": {"hire_usd_day": 45000.0, "aux_tonnes_day": 4.5},
    "VES-002": {"hire_usd_day": 20000.0, "aux_tonnes_day": 2.5},
    "VES-003": {"hire_usd_day": 30000.0, "aux_tonnes_day": 3.0},
    "VES-004": {"hire_usd_day": 55000.0, "aux_tonnes_day": 4.0},
    "VES-005": {"hire_usd_day": 22000.0, "aux_tonnes_day": 2.5},
    "VES-006": {"hire_usd_day": 14000.0, "aux_tonnes_day": 2.0},
}

def update_json():
    if not FLEET_JSON.exists():
        print(f"Skipping {FLEET_JSON}, does not exist.")
        return
    with open(FLEET_JSON, "r", encoding="utf-8") as f:
        vessels = json.load(f)
    for v in vessels:
        v_id = v.get("id")
        if v_id in HIRE_RATES:
            v["charter_hire_usd_day"] = HIRE_RATES[v_id]["hire_usd_day"]
            v["aux_fuel_tonnes_day"] = HIRE_RATES[v_id]["aux_tonnes_day"]
    with open(FLEET_JSON, "w", encoding="utf-8") as f:
        json.dump(vessels, f, indent=2)
    print(f"Updated {FLEET_JSON} with hire and aux parameters.")

def update_csv():
    if not FLEET_CSV.exists():
        print(f"Skipping {FLEET_CSV}, does not exist.")
        return
    with open(FLEET_CSV, "r", encoding="utf-8") as f:
        lines = f.readlines()
    header = lines[0].strip()
    if "charter_hire_usd_day" not in header:
        header += ",charter_hire_usd_day,aux_fuel_tonnes_day\n"
        new_lines = [header]
        for line in lines[1:]:
            parts = line.strip().rsplit(",", 1)
            v_id = line.split(",")[0].strip()
            hire = HIRE_RATES.get(v_id, {}).get("hire_usd_day", 20000.0)
            aux = HIRE_RATES.get(v_id, {}).get("aux_tonnes_day", 2.5)
            new_lines.append(f"{line.strip()},{hire},{aux}\n")
        with open(FLEET_CSV, "w", encoding="utf-8") as f:
            f.writelines(new_lines)
        print(f"Updated {FLEET_CSV} with hire and aux columns.")
    else:
        print(f"{FLEET_CSV} already contains charter hire headers.")

if __name__ == "__main__":
    update_json()
    update_csv()

