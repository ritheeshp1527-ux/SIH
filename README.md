# GreenFleet AI

GreenFleet AI is a maritime voyage-planning prototype for Smart India Hackathon problem SIH26138. Select a vessel and route, review weather along the passage, and compare voyage plans across fuel use, emissions, cost, and sailing time. The project includes a classical optimizer and a quantum-inspired optimization workflow for multi-leg routes.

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
