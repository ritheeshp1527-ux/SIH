# GreenFleet AI

**GreenFleet AI helps a fleet planner decide which vessel, route, and operating speed to use for a cargo voyage.** Built for Smart India Hackathon problem SIH26138, the prototype estimates what each plan costs, when it arrives, how much fuel it consumes, and its lifecycle greenhouse gas emissions. A faster passage can protect a delivery deadline while increasing fuel demand. The planner can inspect that trade-off before choosing a plan.

## From voyage request to decision

The interface follows seven stages. For example, the sample voyage asks how to move 60,000 tonnes from Singapore to Rotterdam within 28 days.

| Stage | What the planner does |
| --- | --- |
| 1. Voyage | Set the ports, cargo weight, departure, and deadline. |
| 2. Fleet | Review candidate vessels or enter a custom vessel profile. |
| 3. Environment | Inspect the mapped passage and weather conditions along its segments. |
| 4. Classical optimization | Evaluate candidate vessel, route, and speed combinations to establish a baseline. |
| 5. Quantum-inspired optimization | Explore a binary optimization model using simulated annealing on conventional hardware. |
| 6. Compare | Examine feasible alternatives across cost, sailing time, fuel consumption, and lifecycle emissions. |
| 7. Decision | Review the selected plan and its trade-offs against the alternatives. |

The comparison service computes a **Pareto front** over the feasible candidates it evaluated. A plan stays on the front if improving one metric requires giving up ground on another, or if it already leads on every metric. For example, a cheaper but slower voyage can appear alongside a faster, more expensive one.

## System architecture

The Windows launcher serves the compiled React application and the FastAPI backend on port 8000. MapLibre displays the route in the browser. The backend owns the voyage models, provider selection, evaluation, and optimization.

```mermaid
flowchart TB
    Planner["Fleet planner"] --> UI["React voyage planner and MapLibre map"]
    UI -->|HTTP requests| API["FastAPI endpoints"]
    API --> Fleet["Fleet and fuel services"]
    API --> Env["Route and weather services"]
    API --> Opt["Optimization and comparison services"]
    Fleet --> Data["Vessel profiles and fuel reference data"]
    Env --> Adapter["Live weather route adapter"]
    Adapter --> Engine["In-process SeaRoutes weather engine by default"]
    Adapter -.->|HTTP mode| External["Separate routing and weather service"]
    Opt --> Classical["Classical voyage optimizer"]
    Opt --> Quantum["QUBO builder and simulated annealing"]
    Opt --> Compare["Pareto analysis and decision metrics"]
```

The route adapter runs the Python weather engine in the unified setup. It also supports an HTTP service configuration. Demo providers and reference datasets supply sample inputs for exploring the workflow. See the [route adapter](backend/app/services/external/live_weather_route_adapter.py) and [comparison service](backend/app/services/comparative_analysis_service.py).

## How multi-leg optimization works

The multi-leg endpoint models a fixed six-leg Singapore–Rotterdam corridor. Its decision is more granular than picking one cruising speed for the whole voyage. Each leg gets a speed and fuel choice, while the arrival deadline applies to the complete passage.

```mermaid
flowchart TD
    Input["Vessel, candidate speeds and fuels, deadline"] --> Options["Generate speed and fuel options for each leg"]
    Options --> Prune["Remove options excluded by the modeled emission control zones"]
    Prune --> DP["Dynamic programming baseline on an hourly time grid"]
    Prune --> Q["Build a quadratic unconstrained binary optimization model"]
    Q --> SA["Simulated annealing"]
    DP -.->|Feasible schedule seeds the search| SA
    SA --> Decode["Decode schedule and check feasibility"]
    DP --> Report["Per-leg schedule, cost, time, and gap metrics"]
    Decode --> Report
```

For example, the model excludes heavy fuel oil on designated emission-control legs when the vessel lacks a scrubber. The QUBO encodes one option per leg and a voyage-wide time budget. If annealing returns an invalid schedule and dynamic programming found a feasible one, the endpoint returns the baseline schedule. This fallback and the baseline seed matter when interpreting a result that matches the baseline. See the [multi-leg endpoint](backend/app/api/v1/endpoints/optimization.py) and [QUBO builder](backend/app/optimization/qubo/multileg_qubo_builder.py).

## Run locally on Windows

Install Python, Node.js, and npm. From the repository root in PowerShell, create the Python environment and install the backend and frontend dependencies.

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
npm --prefix frontend ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
.\start_all.ps1
```

The startup script builds the React frontend on first launch and serves it through FastAPI. Open [GreenFleet AI](http://localhost:8000), explore the [interactive API docs](http://localhost:8000/docs), or check [server health](http://localhost:8000/health). Press Ctrl+C in the server terminal to stop it.

After editing the frontend, run `.\start_all.ps1 -RebuildFrontend` to refresh the bundle. If the Windows reload worker fails to start, serve the existing bundle directly from the repository root:

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --port 8000
```

## Verify a change

Run the backend and frontend tests from the repository root:

```powershell
.\.venv\Scripts\python.exe -m pytest backend/tests
npm --prefix frontend test
```

The [milestone verification scripts](execution/) cover vessel performance, weather timing, Pareto comparisons, multi-leg optimization, and voyage integration. Their [implementation directives](directives/) describe the expected behavior.

## Project layout

- [backend/](backend/) contains the FastAPI application, voyage models, optimization engines, and demo data.
- [frontend/](frontend/) contains the React and TypeScript voyage planner and MapLibre route viewer.
- [searoutes-weather/](searoutes-weather/) contains the routing and weather service and its frontend.
- The [technical specification](docs/GREENFLEET_AI_TECHNICAL_SPECIFICATION.pdf) documents the system design.
