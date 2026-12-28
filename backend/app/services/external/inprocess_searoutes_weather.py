"""
In-Process SeaRoutes + Open-Meteo Weather & Climatology Engine (Phase C Merge).

Replaces the standalone Express/Node server on port 3001 by:
  1. Invoking the local `searoute-ts` package via a short Node one-shot subprocess
     to compute realistic maritime corridors (Suez, Panama, Cape alternatives).
  2. Querying Open-Meteo Weather & Marine APIs directly from Python via `httpx`
     with a 30-minute TTL cache and regional seasonal climatology fallback (> 8 days).
  3. Scoring and ranking candidate routes with the exact same weights and
     environmental intelligence metrics as the reference engine.
"""

import json
import logging
import math
import os
import subprocess
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx

logger = logging.getLogger("maritime.inprocess_searoutes")

_PROJECT_ROOT = Path(__file__).resolve().parents[4]
_SEAROUTES_BACKEND_DIR = _PROJECT_ROOT / "searoutes-weather" / "backend"

WEATHER_API_URL = "https://api.open-meteo.com/v1/forecast"
MARINE_API_URL = "https://marine-api.open-meteo.com/v1/marine"

STRONG_ADVERSE_CURRENT = -2.0
MEANINGFUL_ADVERSE_CURRENT = -0.5


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371e3
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * (math.sin(dlambda / 2.0) ** 2)
    return r * (2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a))))


def _calculate_bearing(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dlambda = math.radians(lon2 - lon1)
    y = math.sin(dlambda) * math.cos(phi2)
    x = math.cos(phi1) * math.sin(phi2) - math.sin(phi1) * math.cos(phi2) * math.cos(dlambda)
    bearing = (math.degrees(math.atan2(y, x)) + 360.0) % 360.0
    return bearing


def _derive_sea_state(wave_height: Optional[float]) -> Optional[int]:
    if wave_height is None:
        return None
    if wave_height == 0:
        return 0
    if wave_height <= 0.1:
        return 1
    if wave_height <= 0.5:
        return 2
    if wave_height <= 1.25:
        return 3
    if wave_height <= 2.5:
        return 4
    if wave_height <= 4.0:
        return 5
    if wave_height <= 6.0:
        return 6
    if wave_height <= 9.0:
        return 7
    if wave_height <= 14.0:
        return 8
    return 9


def _calculate_along_track_current(
    velocity: Optional[float],
    direction: Optional[float],
    route_bearing: Optional[float],
) -> Optional[float]:
    if velocity is None or direction is None or route_bearing is None:
        return None
    angle_diff = math.radians(direction) - math.radians(route_bearing)
    return round(velocity * math.cos(angle_diff), 2)


def _derive_storm_flag(wind_speed: Optional[float], wave_height: Optional[float]) -> bool:
    if wind_speed is not None and wind_speed >= 34.0:
        return True
    if wave_height is not None and wave_height >= 6.0:
        return True
    return False


def _derive_weather_risk_level(
    storm_flag: bool,
    wind_speed: Optional[float],
    wave_height: Optional[float],
    along_track_current: Optional[float],
) -> Optional[str]:
    if storm_flag or (wave_height is not None and wave_height >= 6.0):
        return "CRITICAL"
    if (
        (wind_speed is not None and wind_speed > 30.0)
        or (wave_height is not None and wave_height > 3.0)
        or (along_track_current is not None and along_track_current <= STRONG_ADVERSE_CURRENT)
    ):
        return "HIGH"
    if (
        (wind_speed is not None and wind_speed >= 20.0)
        or (wave_height is not None and wave_height >= 1.5)
        or (along_track_current is not None and along_track_current <= MEANINGFUL_ADVERSE_CURRENT)
    ):
        return "MODERATE"
    if wind_speed is None and wave_height is None:
        return None
    return "LOW"


def _get_seasonal_climatology(lat: float, lon: float, dt: datetime) -> Dict[str, float]:
    month = dt.month - 1  # 0..11
    is_summer = 5 <= month <= 8
    is_winter = month == 11 or month <= 2

    if -5 <= lat <= 12 and 95 <= lon <= 110:
        return {
            "waveHeight": 0.9,
            "waveDirection": 210.0,
            "oceanCurrentVelocity": 0.7,
            "oceanCurrentDirection": 310.0,
            "windSpeed": 10.0,
            "windDirection": 200.0,
        }
    if 5 <= lat <= 25 and 55 <= lon <= 95:
        return {
            "waveHeight": 2.8 if is_summer else 1.4,
            "waveDirection": 225.0 if is_summer else 45.0,
            "oceanCurrentVelocity": 1.2 if is_summer else 0.6,
            "oceanCurrentDirection": 80.0 if is_summer else 250.0,
            "windSpeed": 22.0 if is_summer else 12.0,
            "windDirection": 225.0 if is_summer else 45.0,
        }
    if 12 <= lat <= 30 and 32 <= lon <= 45:
        return {
            "waveHeight": 1.2,
            "waveDirection": 330.0,
            "oceanCurrentVelocity": 0.4,
            "oceanCurrentDirection": 150.0,
            "windSpeed": 14.0,
            "windDirection": 330.0,
        }
    if 30 <= lat <= 45 and -5 <= lon <= 35:
        return {
            "waveHeight": 1.8 if is_winter else 1.1,
            "waveDirection": 280.0,
            "oceanCurrentVelocity": 0.5,
            "oceanCurrentDirection": 90.0,
            "windSpeed": 16.0 if is_winter else 11.0,
            "windDirection": 290.0,
        }
    if 45 <= lat <= 60 and -15 <= lon <= 10:
        return {
            "waveHeight": 3.2 if is_winter else 1.8,
            "waveDirection": 245.0,
            "oceanCurrentVelocity": 0.9,
            "oceanCurrentDirection": 60.0,
            "windSpeed": 22.0 if is_winter else 14.0,
            "windDirection": 240.0,
        }
    return {
        "waveHeight": 1.5,
        "waveDirection": 220.0,
        "oceanCurrentVelocity": 0.5,
        "oceanCurrentDirection": 90.0,
        "windSpeed": 13.0,
        "windDirection": 230.0,
    }


def _sample_route(
    geometry: Dict[str, Any],
    total_distance_m: float,
    total_duration_ms: float,
    departure_dt: datetime,
    max_samples: int = 40,
) -> List[Dict[str, Any]]:
    coords = geometry.get("coordinates") or []
    if not coords:
        return []

    num_samples = min(max_samples, len(coords))
    interval_m = total_distance_m / max(1, num_samples - 1) if total_distance_m > 0 else 0.0

    samples: List[Dict[str, Any]] = [
        {
            "lat": float(coords[0][1]),
            "lon": float(coords[0][0]),
            "distance_m": 0.0,
            "timestamp": departure_dt,
        }
    ]
    if len(coords) == 1:
        return samples

    current_dist_m = 0.0
    next_target_m = interval_m
    sample_count = 1

    for i in range(len(coords) - 1):
        p1 = coords[i]
        p2 = coords[i + 1]
        seg_dist_m = _haversine_m(float(p1[1]), float(p1[0]), float(p2[1]), float(p2[0]))

        while (
            seg_dist_m > 0
            and total_distance_m > 0
            and current_dist_m + seg_dist_m >= next_target_m
            and sample_count < num_samples - 1
        ):
            ratio = (next_target_m - current_dist_m) / seg_dist_m
            interp_lon = float(p1[0]) + (float(p2[0]) - float(p1[0])) * ratio
            interp_lat = float(p1[1]) + (float(p2[1]) - float(p1[1])) * ratio
            offset_ms = (next_target_m / total_distance_m) * total_duration_ms
            samples.append(
                {
                    "lat": interp_lat,
                    "lon": interp_lon,
                    "distance_m": next_target_m,
                    "timestamp": departure_dt + timedelta(milliseconds=offset_ms),
                }
            )
            next_target_m += interval_m
            sample_count += 1

        current_dist_m += seg_dist_m

    last_coord = coords[-1]
    samples.append(
        {
            "lat": float(last_coord[1]),
            "lon": float(last_coord[0]),
            "distance_m": total_distance_m,
            "timestamp": departure_dt + timedelta(milliseconds=total_duration_ms),
        }
    )
    return samples


def _find_closest_time_index(time_array: List[str], target_dt: datetime) -> int:
    min_diff = float("inf")
    best_idx = -1
    for i, t_str in enumerate(time_array):
        try:
            iso = t_str.replace("Z", "+00:00")
            parsed = datetime.fromisoformat(iso)
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=timezone.utc)
            diff = abs((parsed - target_dt).total_seconds())
            if diff < min_diff:
                min_diff = diff
                best_idx = i
            elif diff > min_diff:
                break
        except Exception:
            continue
    if min_diff > 2 * 3600:
        return -1
    return best_idx


class InProcessSeaRoutesWeatherEngine:
    """
    In-process replacement for the standalone searoutes-weather Express server.
    """

    def __init__(self):
        self._env_cache: Dict[str, Tuple[float, Any, Any]] = {}
        self._voyage_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
        self._env_ttl_s = 30 * 60
        self._voyage_ttl_s = 15 * 60

    def _compute_searoute_alternatives(
        self,
        src_locode: str,
        dst_locode: str,
        vessel_speed: Optional[float],
        vessel_draft: Optional[float],
        k: int = 3,
    ) -> List[Dict[str, Any]]:
        if not _SEAROUTES_BACKEND_DIR.is_dir():
            raise RuntimeError(f"searoutes-weather/backend directory not found at {_SEAROUTES_BACKEND_DIR}")

        opts: Dict[str, Any] = {
            "k": k,
            "suez": True,
            "panama": True,
            "babelmandeb": True,
        }
        if vessel_speed is not None:
            opts["speed_knot"] = vessel_speed
        if vessel_draft is not None:
            opts["draft_m"] = vessel_draft

        script = (
            "const sr = require('searoute-ts'); "
            "require('searoute-ts/ports'); "
            "const [src, dst, optsJson] = process.argv.slice(1); "
            "const opts = JSON.parse(optsJson); "
            "let alts = []; "
            "try { alts = sr.seaRouteAlternatives(src, dst, opts) || []; } catch (e) { alts = []; } "
            "if (!alts.length) { const single = sr.default ? sr.default(src, dst, opts) : sr(src, dst, opts); if (single) alts = [single]; } "
            "console.log(JSON.stringify(alts));"
        )

        proc = subprocess.run(
            ["node", "-e", script, src_locode, dst_locode, json.dumps(opts)],
            cwd=str(_SEAROUTES_BACKEND_DIR),
            capture_output=True,
            text=True,
            timeout=20,
        )
        if proc.returncode != 0:
            err_msg = (proc.stderr or proc.stdout or "searoute-ts execution failed").strip()
            raise ValueError(f"Route generation failed: {err_msg}")

        raw_alts = json.loads(proc.stdout.strip() or "[]")
        if not raw_alts:
            raise ValueError("Routing failure: no navigable path found")

        effective_speed = vessel_speed if (vessel_speed and vessel_speed > 0) else 14.0
        results: List[Dict[str, Any]] = []
        for idx, feat in enumerate(raw_alts):
            props = feat.get("properties") or {}
            dist_nm = float(props.get("length") or 0.0)
            dur_hrs = float(props.get("duration") or 0.0)
            if not dur_hrs and dist_nm > 0:
                dur_hrs = dist_nm / effective_speed
            results.append(
                {
                    "distance_nm": dist_nm,
                    "duration_ms": dur_hrs * 3600000.0,
                    "geometry": feat.get("geometry") or {"type": "LineString", "coordinates": []},
                    "provider": "Eurostat SeaRoute (searoute-ts in-process)",
                    "metadata": {
                        "draft": vessel_draft,
                        "speed": effective_speed,
                        "candidateIndex": idx,
                        **props,
                    },
                }
            )
        return results

    def _fetch_environmental_points(
        self,
        geometry: Dict[str, Any],
        departure_dt: datetime,
        vessel_speed: Optional[float],
        total_distance_m: float,
        total_duration_ms: float,
    ) -> List[Dict[str, Any]]:
        eff_speed = vessel_speed if (vessel_speed and vessel_speed > 0) else 14.0
        eff_duration_ms = (
            total_duration_ms
            if total_duration_ms > 0
            else ((total_distance_m / 1852.0) / eff_speed) * 3600000.0
        )

        samples = _sample_route(geometry, total_distance_m, eff_duration_ms, departure_dt)
        if not samples:
            return []

        now_dt = datetime.now(timezone.utc)
        total_days_needed = math.ceil(((departure_dt - now_dt).total_seconds() * 1000.0 + eff_duration_ms) / 86400000.0)
        weather_days = max(1, min(total_days_needed, 16))
        marine_days = max(1, min(total_days_needed, 8))

        lats = ",".join(str(p["lat"]) for p in samples)
        lons = ",".join(str(p["lon"]) for p in samples)
        cache_key = f"{lats}_{lons}_w{weather_days}_m{marine_days}"

        now_ts = time.time()
        weather_data = None
        marine_data = None
        cached = self._env_cache.get(cache_key)
        if cached and (now_ts - cached[0] < self._env_ttl_s):
            weather_data, marine_data = cached[1], cached[2]
        else:
            with httpx.Client(timeout=8.0) as client:
                try:
                    w_resp = client.get(
                        WEATHER_API_URL,
                        params={
                            "latitude": lats,
                            "longitude": lons,
                            "hourly": "wind_speed_10m,wind_direction_10m",
                            "forecast_days": weather_days,
                            "cell_selection": "sea",
                        },
                    )
                    if w_resp.status_code == 200:
                        weather_data = w_resp.json()
                except Exception as exc:
                    logger.warning("Open-Meteo Weather API warning: %s", exc)

                try:
                    m_resp = client.get(
                        MARINE_API_URL,
                        params={
                            "latitude": lats,
                            "longitude": lons,
                            "hourly": "wave_height,wave_direction,ocean_current_velocity,ocean_current_direction",
                            "forecast_days": marine_days,
                            "cell_selection": "sea",
                        },
                    )
                    if m_resp.status_code == 200:
                        marine_data = m_resp.json()
                except Exception as exc:
                    logger.warning("Open-Meteo Marine API warning: %s", exc)

            if weather_data is not None or marine_data is not None:
                self._env_cache[cache_key] = (now_ts, weather_data, marine_data)
                if len(self._env_cache) > 100:
                    self._env_cache.pop(next(iter(self._env_cache)))

        weather_list = weather_data if isinstance(weather_data, list) else ([weather_data] if weather_data else [])
        marine_list = marine_data if isinstance(marine_data, list) else ([marine_data] if marine_data else [])

        forecast_limit_s = 8 * 86400.0
        env_points: List[Dict[str, Any]] = []

        for i, sample in enumerate(samples):
            pt_dt: datetime = sample["timestamp"]
            w_hourly = weather_list[i].get("hourly") if i < len(weather_list) and isinstance(weather_list[i], dict) else None
            m_hourly = marine_list[i].get("hourly") if i < len(marine_list) and isinstance(marine_list[i], dict) else None

            wind_speed: Optional[float] = None
            wind_dir: Optional[float] = None
            wave_height: Optional[float] = None
            wave_dir: Optional[float] = None
            cur_vel: Optional[float] = None
            cur_dir: Optional[float] = None

            if w_hourly and w_hourly.get("time"):
                t_idx = _find_closest_time_index(w_hourly["time"], pt_dt)
                if t_idx != -1:
                    wind_speed = w_hourly.get("wind_speed_10m", [None])[t_idx]
                    wind_dir = w_hourly.get("wind_direction_10m", [None])[t_idx]

            if m_hourly and m_hourly.get("time"):
                t_idx = _find_closest_time_index(m_hourly["time"], pt_dt)
                if t_idx != -1:
                    wave_height = m_hourly.get("wave_height", [None])[t_idx]
                    wave_dir = m_hourly.get("wave_direction", [None])[t_idx]
                    cur_vel = m_hourly.get("ocean_current_velocity", [None])[t_idx]
                    cur_dir = m_hourly.get("ocean_current_direction", [None])[t_idx]

            time_since_dep_s = (pt_dt - departure_dt).total_seconds()
            is_climatology = False
            if (
                time_since_dep_s > forecast_limit_s
                or wave_height is None
                or cur_vel is None
                or wind_speed is None
            ):
                clim = _get_seasonal_climatology(sample["lat"], sample["lon"], pt_dt)
                if wave_height is None or time_since_dep_s > forecast_limit_s:
                    wave_height = clim["waveHeight"]
                    wave_dir = clim["waveDirection"]
                    is_climatology = True
                if cur_vel is None or time_since_dep_s > forecast_limit_s:
                    cur_vel = clim["oceanCurrentVelocity"]
                    cur_dir = clim["oceanCurrentDirection"]
                    is_climatology = True
                if wind_speed is None:
                    wind_speed = clim["windSpeed"]
                    wind_dir = clim["windDirection"]
                    is_climatology = True

            local_bearing: Optional[float] = None
            if i < len(samples) - 1:
                local_bearing = _calculate_bearing(sample["lat"], sample["lon"], samples[i + 1]["lat"], samples[i + 1]["lon"])
            elif i > 0:
                local_bearing = _calculate_bearing(samples[i - 1]["lat"], samples[i - 1]["lon"], sample["lat"], sample["lon"])

            sea_state = _derive_sea_state(wave_height)
            along_track = _calculate_along_track_current(cur_vel, cur_dir, local_bearing)
            storm_flag = _derive_storm_flag(wind_speed, wave_height)
            risk_level = _derive_weather_risk_level(storm_flag, wind_speed, wave_height, along_track)

            env_points.append(
                {
                    "latitude": sample["lat"],
                    "longitude": sample["lon"],
                    "timestamp": pt_dt.isoformat().replace("+00:00", "Z"),
                    "windSpeed": wind_speed,
                    "windDirection": wind_dir,
                    "waveHeight": wave_height,
                    "waveDirection": wave_dir,
                    "wavePeriod": None,
                    "oceanCurrentVelocity": cur_vel,
                    "oceanCurrentDirection": cur_dir,
                    "seaState": sea_state,
                    "alongTrackCurrent": along_track,
                    "stormFlag": storm_flag,
                    "weatherRiskLevel": risk_level,
                    "visibility": None,
                    "isClimatology": is_climatology,
                }
            )
        return env_points

    def _rank_candidates(self, candidates: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        scored = []
        for cand in candidates:
            pts = cand.get("environmentalPoints") or []
            if not pts:
                scored.append(cand)
                continue

            total_pts = len(pts)
            weather_valid = 0
            marine_valid = 0
            sum_wind = 0.0
            sum_wave = 0.0
            sum_adverse = 0.0
            sum_favorable = 0.0
            risk_penalty = 0.0
            has_storm = False

            for p in pts:
                if p.get("windSpeed") is not None:
                    weather_valid += 1
                    sum_wind += float(p["windSpeed"])
                if p.get("waveHeight") is not None:
                    sum_wave += float(p["waveHeight"])
                if p.get("alongTrackCurrent") is not None:
                    atc = float(p["alongTrackCurrent"])
                    if atc < 0:
                        sum_adverse += abs(atc)
                    elif atc > 0:
                        sum_favorable += atc
                if p.get("waveHeight") is not None or p.get("alongTrackCurrent") is not None:
                    marine_valid += 1
                if p.get("stormFlag"):
                    has_storm = True
                rl = p.get("weatherRiskLevel")
                if rl == "MODERATE":
                    risk_penalty += 10
                elif rl == "HIGH":
                    risk_penalty += 50
                elif rl == "CRITICAL":
                    risk_penalty += 200

            distance_score = float(cand["distance"]) / 1852.0
            avg_wind = (sum_wind / weather_valid) if weather_valid > 0 else 0.0
            wind_score = avg_wind * 50.0
            avg_wave = (sum_wave / marine_valid) if marine_valid > 0 else 0.0
            wave_score = (avg_wave * 200.0) if marine_valid > 0 else None
            current_score = (
                ((sum_adverse / marine_valid) * 100.0 - (sum_favorable / marine_valid) * 100.0)
                if marine_valid > 0
                else None
            )
            storm_penalty = 5000.0 if has_storm else 0.0
            total_score = distance_score + wind_score + (wave_score or 0.0) + (current_score or 0.0) + risk_penalty + storm_penalty

            parts = []
            if distance_score > 0:
                parts.append(f"Distance component: {round(distance_score)}")
            if wind_score > 0:
                parts.append(f"Wind penalty: {round(wind_score)}")
            if wave_score is not None:
                parts.append(f"Wave penalty: {round(wave_score)}")
            if current_score is not None and current_score < 0:
                parts.append(f"Favorable current benefit: {round(abs(current_score))}")
            if current_score is not None and current_score > 0:
                parts.append(f"Adverse current penalty: {round(current_score)}")
            if storm_penalty > 0:
                parts.append("SEVERE STORM PENALTY APPLIED")

            cand_copy = dict(cand)
            cand_copy["optimization"] = {
                "score": total_score,
                "rank": 0,
                "distanceScore": distance_score,
                "windScore": wind_score,
                "waveScore": wave_score,
                "currentScore": current_score,
                "riskScore": risk_penalty,
                "stormPenalty": storm_penalty,
                "marineCoverageRatio": marine_valid / total_pts,
                "weatherCoverageRatio": weather_valid / total_pts,
                "explanation": ", ".join(parts) or "Baseline maritime evaluation",
            }
            scored.append(cand_copy)

        scored.sort(key=lambda c: c["optimization"]["score"] if "optimization" in c else float("inf"))
        for idx, c in enumerate(scored):
            if "optimization" in c:
                c["optimization"]["rank"] = idx + 1
            c["isPrimary"] = idx == 0
        return scored

    def evaluate_voyage(self, ref_payload: Dict[str, Any]) -> Dict[str, Any]:
        src = str(ref_payload.get("sourcePort", "")).strip().upper()
        dst = str(ref_payload.get("destinationPort", "")).strip().upper()
        speed = ref_payload.get("vesselSpeed")
        draft = ref_payload.get("vesselDraft")
        dep_ts = ref_payload.get("departureTimestamp")

        if dep_ts:
            dep_dt = datetime.fromisoformat(str(dep_ts).replace("Z", "+00:00"))
            if dep_dt.tzinfo is None:
                dep_dt = dep_dt.replace(tzinfo=timezone.utc)
        else:
            dep_dt = datetime.now(timezone.utc)

        route_results = self._compute_searoute_alternatives(src, dst, speed, draft, k=3)
        candidates: List[Dict[str, Any]] = []

        for r in route_results:
            distance_m = r["distance_nm"] * 1852.0
            duration_ms = r["duration_ms"]
            try:
                env_points = self._fetch_environmental_points(r["geometry"], dep_dt, speed, distance_m, duration_ms)
            except Exception as exc:
                logger.warning("Environmental fetch failed, preserving route: %s", exc)
                env_points = []

            candidates.append(
                {
                    "id": str(uuid.uuid4()),
                    "isPrimary": False,
                    "distance": distance_m,
                    "duration": duration_ms,
                    "geometry": r["geometry"],
                    "environmentalPoints": env_points,
                    "metadata": {
                        "provider": r["provider"],
                        **r["metadata"],
                    },
                }
            )

        ranked = self._rank_candidates(candidates)
        if ranked and not any("optimization" in c for c in ranked):
            ranked[0]["isPrimary"] = True

        primary = next((c for c in ranked if c.get("isPrimary")), None)
        fuel_input = None
        if primary:
            fuel_input = {
                "distanceNm": round(primary["distance"] / 1852.0, 2),
                "speedKnots": speed or 14.0,
                "draftMeters": draft,
            }

        return {
            "voyageRequest": ref_payload,
            "routes": ranked,
            "fuelModelInput": fuel_input,
        }
