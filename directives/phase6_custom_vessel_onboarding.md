# Directive: Custom Ship Onboarding & Any-Ship Feasibility Registry

## 1. Purpose & Scope
Allows operators/clients to onboard any custom vessel (IMO, class, cargo DWT, design draft, speed envelope, engine power, daily charter hire, auxiliary load, and compatible fuels) in **Stage 02** and evaluate it end-to-end across **Stages 03–07** (Weather/Draft screening, Classical Optimization, Quantum-Inspired & Multi-Leg QUBO, 4D Pareto Compare, and Executive Dispatch Decision).

---

## 2. Files Modified & Created

### Backend
- **Modified**: [`backend/app/models/vessel.py`](file:///c:/Users/Ritheesh/Desktop/WORK/Projects/SIH_1/backend/app/models/vessel.py)
  - Added `is_custom: bool = False` on `Vessel`.
  - Added `CustomVesselCreateRequest` with speed-envelope validation (`max_speed_knots > min_speed_knots`).
- **Modified**: [`backend/app/services/fuel_intelligence_service.py`](file:///c:/Users/Ritheesh/Desktop/WORK/Projects/SIH_1/backend/app/services/fuel_intelligence_service.py)
  - Added `register_custom_vessel()` and `delete_custom_vessel()`.
  - Added disk persistence in `backend/app/data/custom_vessels.json` (only when `vessels is None`, keeping unit test mocks isolated).
  - Added `MGO` $\leftrightarrow$ `MDO` distillate alias bridging across `external`/`demo` fuel catalogs.
- **Modified**: [`backend/app/api/v1/endpoints/fuel.py`](file:///c:/Users/Ritheesh/Desktop/WORK/Projects/SIH_1/backend/app/api/v1/endpoints/fuel.py)
  - Added `POST /api/v1/fuel/vessels` (`201`) and `DELETE /api/v1/fuel/vessels/{vessel_id}`.

### Frontend
- **Modified**: [`frontend/src/types/vessel.ts`](file:///c:/Users/Ritheesh/Desktop/WORK/Projects/SIH_1/frontend/src/types/vessel.ts)
  - Added `is_custom?: boolean` and `CustomVesselCreateRequest`.
- **Modified**: [`frontend/src/services/api.ts`](file:///c:/Users/Ritheesh/Desktop/WORK/Projects/SIH_1/frontend/src/services/api.ts)
  - Added `createCustomVessel()` and `deleteCustomVessel()`.
- **Modified**: [`frontend/src/components/Stage02Fleet.tsx`](file:///c:/Users/Ritheesh/Desktop/WORK/Projects/SIH_1/frontend/src/components/Stage02Fleet.tsx)
  - Added **"+ Add Custom Ship"** (`#toggle-add-custom-ship-btn`), collapsible **`#custom-ship-form`** with 3 archetype presets, fuel selector pills, and **Remove** button on custom vessel cards.

### Verification Script
- **Created**: [`execution/verify_custom_vessel_onboarding.py`](file:///c:/Users/Ritheesh/Desktop/WORK/Projects/SIH_1/execution/verify_custom_vessel_onboarding.py)

---

## 3. Verification Commands
```powershell
.\.venv\Scripts\python.exe execution/verify_custom_vessel_onboarding.py
node --test frontend/src/tests/*.test.mjs --run
npm --prefix frontend run build
```

---

## 4. Rollback / Revert Instructions (Worst Case)
To clear only user-added custom vessels without reverting code:
```powershell
Remove-Item backend\app\data\custom_vessels.json -ErrorAction SilentlyContinue
```

To revert all code changes for this feature (assuming previous milestones were committed, or selectively restoring these files):
```powershell
git checkout -- backend/app/models/vessel.py backend/app/services/fuel_intelligence_service.py backend/app/api/v1/endpoints/fuel.py frontend/src/types/vessel.ts frontend/src/services/api.ts frontend/src/components/Stage02Fleet.tsx
Remove-Item execution/verify_custom_vessel_onboarding.py -ErrorAction SilentlyContinue
Remove-Item backend/app/data/custom_vessels.json -ErrorAction SilentlyContinue
npm --prefix frontend run build
```
