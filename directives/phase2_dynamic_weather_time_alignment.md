# SOP: Milestone 2 — Dynamic Weather Time-Alignment (Hour-by-Hour SOG/ETA Integration)

## 1. Goal & Scope
Upgrade the environmental assessment and routing pipeline so that environmental resistance (wind, waves, surface currents) is evaluated dynamically along each leg at the exact time the vessel arrives at that waypoint, rather than statically at departure. Implement a seamless climatological fallback for voyage durations exceeding the Open-Meteo 8-to-10 day marine forecast horizon.

---

## 2. Mathematical Formulation & Time Propagation

### 2.1 Space-Time Iterative Integration
Given:
- Route consisting of ordered segments $i = 0, \dots, N-1$, with lengths $d_i$ ($\text{NM}$) and headings $\theta_{\text{track}, i}$.
- Departure timestamp $T_{\text{arr}, 0} = T_{\text{dep}}$.
- Vessel commanded speed through water $V_{\text{water}}$ ($\text{knots}$).

At each segment $i$:
1. Retrieve environmental conditions at $(lat_i, lon_i)$ at timestamp $T_{\text{arr}, i}$.
2. Compute along-track current:
   $$C_{\text{along}, i} = |\vec{C}_i(T_{\text{arr}, i})| \cdot \cos\left(\theta_{\text{current}, i}(T_{\text{arr}, i}) - \theta_{\text{track}, i}\right)$$
3. Compute Speed Over Ground (SOG):
   $$\text{SOG}_i = V_{\text{water}} + C_{\text{along}, i}$$
   - If $\text{SOG}_i \le 0.0$, flag as `NON_POSITIVE_EFFECTIVE_SPEED` (vessel cannot make headway).
4. Compute segment transit duration:
   $$\Delta t_i = \frac{d_i}{\max(0.1, \text{SOG}_i)}$$
5. Propagate downstream arrival timestamp:
   $$T_{\text{arr}, i+1} = T_{\text{arr}, i} + \Delta t_i$$
6. Compute hydrodynamic resistance factor $f_{\text{env}, i}(T_{\text{arr}, i})$ and fuel consumption.

Total sailing time:
$$T_{\text{voyage}} = \sum_{i=0}^{N-1} \Delta t_i$$

---

## 3. Climatology Fallback for $T > 8\text{ days}$

- **Open-Meteo Marine Horizon**: The ECMWF/Copernicus marine model provides 8 to 10 days of hourly forecast.
- **Deep-Sea Voyages**: Typical transits (e.g. Singapore to Rotterdam, 8,400 NM) require 20–30 days.
- **Fallback Rule**:
  - For $T_{\text{arr}, i} \le T_{\text{dep}} + 8\text{ days}$: Use live hourly marine forecast (`wave_height`, `wave_direction`, `ocean_current_velocity`, `ocean_current_direction`).
  - For $T_{\text{arr}, i} > T_{\text{dep}} + 8\text{ days}$: Use monthly historical seasonal climatology for that latitude/longitude box and month of year.
  - Wind velocity: Continues up to 16 days via Open-Meteo weather API, with climatology fallback beyond 16 days.
  - Zero-Null Guarantee: Never return `undefined` or `NaN` for distant waypoints.

---

## 4. Implementation Checklist

1. **`searoutes-weather/backend/src/services/openmeteo.provider.ts`**:
   - Add monthly climatology lookup table / fallback provider for marine parameters when $T_{\text{arrival}} > 8\text{ days}$.
   - Ensure `findClosestTimeIndex` gracefully delegates to climatological averages instead of clamping or returning undefined.
2. **`backend/app/models/weather_intelligence.py`**:
   - Add `departure_datetime: Optional[datetime]` to `RouteEnvironmentalAssessmentRequest`.
   - Add segment-level `arrival_datetime: Optional[datetime]` and `sog_knots: float` to `SegmentEnvironmentalAssessment`.
3. **`backend/app/services/route_environmental_assessment_service.py`**:
   - Update `assess_route()` to iteratively propagate $T_{\text{arr}, i} = T_{\text{arr}, i-1} + \Delta t_{i-1}$.
   - Pass timestamp into `get_segment_condition(segment_id, timestamp=...)`.
4. **`backend/app/services/voyage_evaluation_service.py`**:
   - Pass candidate's `departure_datetime` into `RouteEnvironmentalAssessmentRequest`.
5. **`execution/verify_milestone2_weather.py`**:
   - Deterministic test script verifying:
     - `TEST-M2-01`: Time propagation across segments (varying $V$ shifts arrival timestamps).
     - `TEST-M2-02`: Dynamic current calculation matches $V + C_{\text{along}}$.
     - `TEST-M2-03`: Beyond-forecast horizon (Day 15) receives valid climatology data without nulls.
     - `TEST-M2-04`: 100% Pytest regression pass.

---

## 5. Verification Results & Sign-Off

- **Verification Status**: ✅ FULLY COMPLETED & VERIFIED
- **Deterministic Test Suite (`execution/verify_milestone2_weather.py`)**:
  - `TEST-M2-01` (Time-Dependent Arrival Propagation): **PASSED** (Commanded speed strictly controls downstream arrival timestamps; $18\text{ kn}$ reaches Segment 1 at 2026-10-16 00:45 UTC, while $10\text{ kn}$ arrives at 2026-10-16 13:31 UTC).
  - `TEST-M2-02` (Speed-Over-Ground Integration): **PASSED** (Assisting current $+2.0\text{ kn}$ produces $\text{SOG}=16.0\text{ kn}$, duration $15.0\text{h}$; opposing current $-2.0\text{ kn}$ produces $\text{SOG}=12.0\text{ kn}$, duration $20.0\text{h}$).
  - `TEST-M2-03` (Climatology Fallback Verification): **PASSED** (Seasonal oceanographic climatology integrates seamlessly for waypoints arriving $>8\text{ days}$ without null/undefined fields).
  - `TEST-M2-04` (VoyageEvaluationService Integration): **PASSED** (End-to-end candidate evaluation dynamically records departure and arrival timestamps and verifies schedule margins).
- **Backend Regression Suite**:
  - `pytest backend/tests/test_classical_optimization.py backend/tests/test_optimization_audit.py backend/tests/test_runtime_data_path.py backend/tests/test_live_weather_bridge.py`: **58/58 PASSED**
- **TypeScript & Frontend Builds**:
  - `searoutes-weather/backend`: `npm run build` compiled with 0 errors.
  - `frontend`: `npm run build` completed with 0 errors.
  - `frontend`: `npm test` passed 117/117 unit and integration tests.

### Key Learnings (Self-Annealing):
1. **Marine Forecast Horizon Guard**: Open-Meteo marine models return forecasts for at most 8 to 10 days. The previous implementation checked `minDiff > 2 hours` and returned index `-1`, leaving marine attributes `undefined` on long voyages. The seasonal climatology fallback table bridges this gap deterministically across the Indian Ocean, Red Sea, Mediterranean, and North Atlantic.
2. **Cumulative Time-Stepping in Optimizer**: By advancing `current_timestamp += timedelta(hours=t_weather)` across each segment, downstream weather queries now accurately reflect the ship's actual future presence in that geographic region.

