"""
Master System Audit & Full Verification Suite: GreenFleet AI
============================================================
Runs all 5 milestone verification suites deterministically:
  - Milestone 1: Physics Drag Calibration & Commercial Cost Function
  - Milestone 2: Dynamic Weather Time-Alignment & Seasonal Climatology
  - Milestone 3: True 4-Objective Pareto Dominance Engine
  - Milestone 4: Multi-Leg Passage Corridor & Dynamic Programming QUBO
  - Milestone 5: End-to-End System Integration, Hard ECA & Audit Trace
"""

import os
import sys
import subprocess
import time

SUITES = [
    ("Milestone 1: Commercial Cost & Physics Drag Calibration", "execution/verify_milestone1_physics.py"),
    ("Milestone 2: Dynamic Weather Time-Alignment & Climatology", "execution/verify_milestone2_weather.py"),
    ("Milestone 3: True 4D Pareto Dominance Engine", "execution/verify_milestone3_pareto.py"),
    ("Milestone 4: Multi-Leg Corridor Routing & QUBO Upgrade", "execution/verify_milestone4_multileg.py"),
    ("Milestone 5: End-to-End System Integration & Audit Trace", "execution/verify_milestone5_integration.py"),
]


def run_command(cmd, desc):
    print(f"\n================================================================================")
    print(f"▶ EXECUTING: {desc}")
    print(f"  Command: {cmd}")
    print(f"================================================================================")
    t0 = time.perf_counter()
    res = subprocess.run(cmd, shell=True, capture_output=True, text=True)
    elapsed = time.perf_counter() - t0

    if res.stdout:
        print(res.stdout.strip())
    if res.returncode != 0:
        if res.stderr:
            print(f"[STDERR]:\n{res.stderr.strip()}", file=sys.stderr)
        print(f"\n❌ FAILED: {desc} (Exit Code: {res.returncode}, {elapsed:.2f}s)")
        return False, elapsed
    else:
        print(f"\n✅ PASSED: {desc} ({elapsed:.2f}s)")
        return True, elapsed


def main():
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    os.chdir(root)

    print("################################################################################")
    print("        GREENFLEET AI — COMPREHENSIVE ARCHITECTURAL AUDIT & VERIFICATION        ")
    print("################################################################################")
    print(f"  Timestamp: {time.strftime('%Y-%m-%d %H:%M:%S UTC', time.gmtime())}")
    print(f"  Workspace: {root}\n")

    results = []
    total_start = time.perf_counter()

    for desc, script_path in SUITES:
        cmd = f"{sys.executable} {script_path}"
        success, elapsed = run_command(cmd, desc)
        results.append((desc, success, elapsed))
        if not success:
            print("\n❌ Audit halted due to test failure.")
            sys.exit(1)

    total_elapsed = time.perf_counter() - total_start

    print("\n################################################################################")
    print("                          FINAL AUDIT SUMMARY REPORT                            ")
    print("################################################################################")
    all_passed = True
    for desc, success, elapsed in results:
        status_str = "PASSED" if success else "FAILED"
        mark = "✓" if success else "✗"
        print(f"  [{mark}] {desc:<62} {status_str} ({elapsed:.2f}s)")
        if not success:
            all_passed = False

    print("--------------------------------------------------------------------------------")
    print(f"  Total Verification Time: {total_elapsed:.2f}s")
    if all_passed:
        print(f"  STATUS: 100% OF ALL 5 MILESTONE VERIFICATION SUITES PASSED DETERMINISTICALLY")
        print("################################################################################\n")
    else:
        print(f"  STATUS: VERIFICATION FAILED")
        print("################################################################################\n")
        sys.exit(1)


if __name__ == "__main__":
    main()

