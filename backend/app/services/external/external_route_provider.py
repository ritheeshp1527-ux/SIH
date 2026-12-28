from pathlib import Path
from typing import List, Optional, Dict
from fastapi import HTTPException

from backend.app.services.interfaces.route_provider import RouteProviderBase
from backend.app.models.maritime_network import (
    Port,
    Waypoint,
    RouteSegment,
    MaritimeRoute,
)
from backend.app.models.vessel import Vessel
from backend.app.models.route import Route, Checkpoint
from backend.app.data.ingestion.route_ingestion import MaritimeNetworkIngestionService
import httpx
import logging
from backend.app.models.live_weather_route import LiveVoyageRequest
from backend.app.services.external.live_weather_route_adapter import LiveWeatherRouteAdapter
from backend.app.services.fuel_intelligence_service import FuelIntelligenceService
from backend.app.services.demo.demo_route_provider import DemoRouteProvider

# UN/LOCODE alias map for backwards compatibility with demo identifiers
LOCODE_ALIASES: Dict[str, str] = {
    "PORT-SG": "SGSIN",
    "PORT-RTM": "NLRTM",
}
REVERSE_ALIASES: Dict[str, str] = {v: k for k, v in LOCODE_ALIASES.items()}

def resolve_locode(port_id: str) -> str:
    cleaned = port_id.strip()
    return LOCODE_ALIASES.get(cleaned, cleaned.upper())

class ExternalRouteProvider(RouteProviderBase):
    """
    Route Provider consuming external maritime datasets (e.g. stage3_maritime_routes.csv).
    Loads 20 global routes connecting Mumbai, Rotterdam, Singapore, Dubai, and New York.
    Supports UN/LOCODE identifiers while maintaining backward-compatible aliases for demo codes.
    """
    _shared_global_ports_cache: Dict[str, Port] = {}

    def __init__(self, data_dir: Optional[Path] = None):
        self._ingestion = MaritimeNetworkIngestionService(data_dir=data_dir)
        (
            self._maritime_routes,
            self._segments,
            self._waypoints,
            self._ports
        ) = self._ingestion.load_routes()
        self._demo_provider = DemoRouteProvider()
        self._live_adapter = LiveWeatherRouteAdapter(fuel_service=FuelIntelligenceService())
        if not ExternalRouteProvider._shared_global_ports_cache:
            self._fetch_global_ports()
        self._global_ports_cache = ExternalRouteProvider._shared_global_ports_cache

    def _fetch_global_ports(self):
        import json
        cache_file = Path(__file__).resolve().parent.parent.parent / "data" / "external" / "global_ports.json"
        if cache_file.exists():
            try:
                with open(cache_file, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    for pid, info in data.items():
                        ExternalRouteProvider._shared_global_ports_cache[pid] = Port(
                            id=pid,
                            name=info.get("name", pid),
                            country=info.get("country", ""),
                            longitude=info.get("coordinates", [0,0])[0],
                            latitude=info.get("coordinates", [0,0])[1],
                            draft_limit_m=100.0,
                            max_vessel_capacity_tonnes=500000.0,
                            fuel_availability=[]
                        )
                return
            except Exception as e:
                logging.getLogger(__name__).warning(f"Failed to load cached global ports: {e}")

        try:
            with httpx.Client(timeout=4.0) as client:
                response = client.get("https://cdn.jsdelivr.net/npm/searoute-ts@2.3.0/dist/ports.json")
                if response.status_code == 200:
                    data = response.json()
                    for pid, info in data.items():
                        ExternalRouteProvider._shared_global_ports_cache[pid] = Port(
                            id=pid,
                            name=info.get("name", pid),
                            country=info.get("country", ""),
                            longitude=info.get("coordinates", [0,0])[0],
                            latitude=info.get("coordinates", [0,0])[1],
                            draft_limit_m=100.0,
                            max_vessel_capacity_tonnes=500000.0,
                            fuel_availability=[]
                        )
                    try:
                        with open(cache_file, "w", encoding="utf-8") as f:
                            json.dump(data, f)
                    except Exception:
                        pass
        except Exception as e:
            logging.getLogger(__name__).warning(f"Failed to fetch global ports: {e}")

    def get_ports(self) -> List[Port]:
        return list(self._ports.values())

    def get_port_by_id(self, port_id: str) -> Optional[Port]:
        code = resolve_locode(port_id)
        port = self._ports.get(code)
        if port:
            if port_id in LOCODE_ALIASES:
                return port.model_copy(update={"id": port_id})
            return port
        if code in self._global_ports_cache:
            return self._global_ports_cache[code]
        return self._demo_provider.get_port_by_id(port_id)

    def get_waypoints(self) -> List[Waypoint]:
        return list(self._waypoints.values())

    def get_waypoint_by_id(self, waypoint_id: str) -> Optional[Waypoint]:
        wp = self._waypoints.get(waypoint_id)
        if wp:
            return wp
        return self._demo_provider.get_waypoint_by_id(waypoint_id)

    def get_maritime_route_by_id(self, route_id: str) -> Optional[MaritimeRoute]:
        # Direct lookup
        if route_id in self._maritime_routes:
            return self._maritime_routes[route_id]
        # Check demo provider for legacy route ID (e.g. RT-SG-RTM-SUEZ, RT-SG-RTM-CAPE)
        demo_route = self._demo_provider.get_maritime_route_by_id(route_id)
        if demo_route:
            return demo_route
        # Try resolving aliases in route ID
        for rid, route in self._maritime_routes.items():
            if rid.lower() == route_id.lower():
                return route
        return None

    def get_all_maritime_routes(self) -> List[MaritimeRoute]:
        return list(self._maritime_routes.values())

    def get_candidate_routes(
        self,
        origin_port_id: str,
        destination_port_id: str,
        vessel: Optional[Vessel] = None,
        cargo_weight_tonnes: Optional[float] = None
    ) -> List[MaritimeRoute]:
        src_code = resolve_locode(origin_port_id)
        dst_code = resolve_locode(destination_port_id)

        origin_port = self.get_port_by_id(origin_port_id)
        if not origin_port:
            raise HTTPException(
                status_code=404,
                detail=f"Origin port '{origin_port_id}' not found in maritime catalog."
            )

        dest_port = self.get_port_by_id(destination_port_id)
        if not dest_port:
            raise HTTPException(
                status_code=404,
                detail=f"Destination port '{destination_port_id}' not found in maritime catalog."
            )

        candidates: List[MaritimeRoute] = []
        for route_template in self._maritime_routes.values():
            if (
                route_template.origin_port_id == src_code
                and route_template.destination_port_id == dst_code
            ):
                route = route_template.model_copy(deep=True)
                route.origin_port = origin_port
                route.destination_port = dest_port

                # Feasibility checks
                infeasible_reasons: List[str] = []
                if vessel:
                    if origin_port.draft_limit_m and vessel.design_draft_m > origin_port.draft_limit_m:
                        infeasible_reasons.append(
                            f"VESSEL_DRAFT_EXCEEDS_PORT_LIMIT: Vessel draft ({vessel.design_draft_m}m) "
                            f"exceeds origin port {origin_port.name} limit ({origin_port.draft_limit_m}m)."
                        )
                    if dest_port.draft_limit_m and vessel.design_draft_m > dest_port.draft_limit_m:
                        infeasible_reasons.append(
                            f"VESSEL_DRAFT_EXCEEDS_PORT_LIMIT: Vessel draft ({vessel.design_draft_m}m) "
                            f"exceeds destination port {dest_port.name} limit ({dest_port.draft_limit_m}m)."
                        )
                    for seg in route.segments:
                        if seg.draft_limit_m and vessel.design_draft_m > seg.draft_limit_m:
                            infeasible_reasons.append(
                                f"VESSEL_DRAFT_EXCEEDS_SEGMENT_LIMIT: Vessel draft ({vessel.design_draft_m}m) "
                                f"exceeds {seg.id} maximum draft limit ({seg.draft_limit_m}m)."
                            )
                    if vessel.capacity_tonnes > origin_port.max_vessel_capacity_tonnes:
                        infeasible_reasons.append(
                            f"VESSEL_CAPACITY_EXCEEDS_PORT_LIMIT: Vessel capacity ({vessel.capacity_tonnes}t) "
                            f"exceeds origin {origin_port.name} limit ({origin_port.max_vessel_capacity_tonnes}t)."
                        )
                    if vessel.capacity_tonnes > dest_port.max_vessel_capacity_tonnes:
                        infeasible_reasons.append(
                            f"VESSEL_CAPACITY_EXCEEDS_PORT_LIMIT: Vessel capacity ({vessel.capacity_tonnes}t) "
                            f"exceeds destination {dest_port.name} limit ({dest_port.max_vessel_capacity_tonnes}t)."
                        )
                    if cargo_weight_tonnes and cargo_weight_tonnes > vessel.capacity_tonnes:
                        infeasible_reasons.append(
                            f"CARGO_EXCEEDS_VESSEL_CAPACITY: Cargo weight ({cargo_weight_tonnes}t) "
                            f"exceeds vessel capacity ({vessel.capacity_tonnes}t)."
                        )

                if infeasible_reasons:
                    route.feasibility_status = "infeasible"
                    route.infeasibility_reasons = infeasible_reasons
                else:
                    route.feasibility_status = "feasible"
                    route.infeasibility_reasons = []

                candidates.append(route)

        if not candidates:
            try:
                live_req = LiveVoyageRequest(
                    source_port=src_code,
                    destination_port=dst_code,
                    vessel_id=vessel.id if vessel else None
                )
                live_resp = self._live_adapter.evaluate_live_voyage(live_req)
                self.cache_live_routes(live_resp, src_code, dst_code)
                for plan in live_resp.routes:
                    if plan.id in self._maritime_routes:
                        candidates.append(self._maritime_routes[plan.id])
            except Exception as e:
                logging.getLogger(__name__).warning(f"Dynamic routing failed for {src_code}->{dst_code}: {e}")

        return candidates

    def cache_live_routes(self, live_resp, src_code: str, dst_code: str):
        src_code = resolve_locode(src_code)
        dst_code = resolve_locode(dst_code)
        origin_port = self.get_port_by_id(src_code)
        dest_port = self.get_port_by_id(dst_code)
        for idx, plan in enumerate(live_resp.routes):
            # Formulate clear, descriptive route names instead of raw UUIDs
            raw_label = plan.metadata.get("name") or plan.metadata.get("label")
            if not raw_label or raw_label.startswith("a97a") or len(raw_label) > 30:
                if plan.is_primary or idx == 0:
                    route_name = "Primary Route Corridor (via Suez)"
                elif "cape" in plan.id.lower() or plan.distance_nm > 10500:
                    route_name = "Alternative Corridor (via Cape of Good Hope)"
                else:
                    route_name = f"Alternative Corridor {idx + 1} (Optimized Transit)"
            else:
                route_name = raw_label

            # Synthesize an authoritative RouteSegment spanning the full route distance
            seg_id = f"SEG-{plan.id[:8]}-MAIN"
            seg = RouteSegment(
                id=seg_id,
                from_node=src_code,
                to_node=dst_code,
                distance_nm=max(0.1, plan.distance_nm),
                minimum_speed_knots=8.0,
                maximum_speed_knots=24.0,
                notes=route_name
            )
            self._segments[seg_id] = seg

            # Map the 40 real-time Open-Meteo environmental points into the segment's environmental condition
            pts = plan.environmental_points or []
            if pts:
                winds = [p.wind_speed_knots for p in pts if p.wind_speed_knots is not None]
                waves = [p.significant_wave_height_m for p in pts if p.significant_wave_height_m is not None]
                currents = [p.ocean_current_velocity_knots for p in pts if p.ocean_current_velocity_knots is not None]
                along_currents = [p.along_track_current_knots for p in pts if p.along_track_current_knots is not None]

                avg_wind = round(sum(winds) / len(winds), 1) if winds else 12.0
                avg_wave = round(sum(waves) / len(waves), 2) if waves else 1.0
                avg_curr = round(sum(currents) / len(currents), 2) if currents else 0.5
                avg_along = round(sum(along_currents) / len(along_currents), 2) if along_currents else 0.0

                from backend.app.models.weather_intelligence import SegmentEnvironmentalCondition
                from backend.app.services.demo.demo_weather_provider import DemoWeatherProvider
                DemoWeatherProvider.register_dynamic_segment_condition(SegmentEnvironmentalCondition(
                    segment_id=seg_id,
                    segment_name=route_name,
                    wind_speed_knots=avg_wind,
                    significant_wave_height_m=avg_wave,
                    sea_state=max(1, min(7, int(avg_wave * 1.5 + 1))),
                    ocean_current_speed_knots=avg_curr,
                    along_track_current_knots=avg_along,
                    visibility_nm=10.0,
                    storm_flag=False,
                    weather_risk_level="LOW"
                ))

            route = MaritimeRoute(
                id=plan.id,
                name=route_name,
                origin_port_id=src_code,
                destination_port_id=dst_code,
                origin_port=origin_port,
                destination_port=dest_port,
                waypoint_ids=[f"WP-{src_code}", f"WP-{dst_code}"],
                waypoints=[],
                segment_ids=[seg_id],
                segments=[seg],
                total_distance_nm=max(0.1, plan.distance_nm),
                estimated_transit_hours=max(0.1, plan.duration_hours if plan.duration_hours > 0 else (plan.distance_nm / 14.0 if plan.distance_nm > 0 else 1.0)),
                estimated_transit_days=max(0.01, (plan.duration_hours if plan.duration_hours > 0 else (plan.distance_nm / 14.0 if plan.distance_nm > 0 else 1.0)) / 24.0),
                route_cost=0.0,
                restrictions=[],
                feasibility_status="feasible",
                infeasibility_reasons=[],
                route_type="open_ocean",
                disclaimer="Live dynamic SeaRoute"
            )
            self._maritime_routes[route.id] = route

    def get_routes(self, source: str, destination: str) -> List[Route]:
        """Backward compatibility helper returning legacy Route objects."""
        legacy_routes = []
        for r in self._maritime_routes.values():
            origin_name = self._ports.get(r.origin_port_id, Port(id="", name=r.origin_port_id, country="", latitude=0, longitude=0, draft_limit_m=10, max_vessel_capacity_tonnes=100000, fuel_availability=[])).name
            dest_name = self._ports.get(r.destination_port_id, Port(id="", name=r.destination_port_id, country="", latitude=0, longitude=0, draft_limit_m=10, max_vessel_capacity_tonnes=100000, fuel_availability=[])).name
            
            checkpoints = []
            for i, wid in enumerate(r.waypoint_ids):
                wp = self._waypoints.get(wid)
                if wp:
                    checkpoints.append(Checkpoint(
                        name=wp.name,
                        latitude=wp.latitude,
                        longitude=wp.longitude,
                        sequence_order=i + 1
                    ))

            legacy_routes.append(Route(
                id=r.id,
                name=r.name,
                source=origin_name,
                destination=dest_name,
                distance=r.total_distance_nm,
                checkpoints=checkpoints,
                is_canal_route=(r.route_type == "canal_transit"),
                estimated_transit_hours=r.estimated_transit_hours
            ))

        exact_matches = [
            lr for lr in legacy_routes
            if source.lower() in lr.source.lower() and destination.lower() in lr.destination.lower()
        ]
        return exact_matches if exact_matches else legacy_routes

    def get_route_by_id(self, route_id: str) -> Optional[Route]:
        routes = self.get_routes("", "")
        for r in routes:
            if r.id == route_id:
                return r
        return None
