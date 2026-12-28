import axios from 'axios';
import { IEnvironmentalProvider } from './environmental.provider';
import { EnvironmentalPoint } from '../models/routePlan.model';
import type * as GeoJSON from 'geojson';
import {
  deriveSeaState,
  calculateAlongTrackCurrent,
  deriveStormFlag,
  deriveWeatherRiskLevel,
  calculateBearing
} from './environmental.intelligence';

export class OpenMeteoEnvironmentalProvider implements IEnvironmentalProvider {
  private readonly MAX_SAMPLES = 40;
  private readonly WEATHER_API_URL = 'https://api.open-meteo.com/v1/forecast';
  private readonly MARINE_API_URL = 'https://marine-api.open-meteo.com/v1/marine';

  // In-memory LRU / TTL Cache
  private static cache = new Map<string, { timestamp: number; weather: any; marine: any }>();
  private readonly CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

  public async getEnvironmentalData(
    geometry: GeoJSON.LineString,
    departureTime: Date,
    vesselSpeedKts: number | undefined,
    totalDistanceM: number,
    totalDurationMs: number
  ): Promise<{ points: EnvironmentalPoint[], rawData: any }> {
    // Defensive fallback: if totalDurationMs is missing or 0, calculate from distance and cruising speed (14 kn)
    const effectiveDurationMs = totalDurationMs > 0 
      ? totalDurationMs 
      : ((totalDistanceM / 1852) / (vesselSpeedKts && vesselSpeedKts > 0 ? vesselSpeedKts : 14.0)) * 3600000;

    // 1. Sample the route
    const sampledPoints = this.sampleRoute(geometry, totalDistanceM, effectiveDurationMs, departureTime);

    if (sampledPoints.length === 0) {
      return { points: [], rawData: null };
    }

    // 2. Calculate Forecast Horizons
    const totalDaysNeeded = Math.ceil((departureTime.getTime() - Date.now() + effectiveDurationMs) / 86400000);
    const weatherForecastDays = Math.max(1, Math.min(totalDaysNeeded, 16));
    const marineForecastDays = Math.max(1, Math.min(totalDaysNeeded, 8));

    // Prepare arrays for batch query
    const latitudes = sampledPoints.map(p => p.lat).join(',');
    const longitudes = sampledPoints.map(p => p.lon).join(',');

    // Cache key based on coordinates signature and forecast horizon
    const cacheKey = `${latitudes}_${longitudes}_w${weatherForecastDays}_m${marineForecastDays}`;
    const cached = OpenMeteoEnvironmentalProvider.cache.get(cacheKey);
    const now = Date.now();

    let weatherResponse = null;
    let marineResponse = null;

    if (cached && (now - cached.timestamp < this.CACHE_TTL_MS)) {
      weatherResponse = cached.weather;
      marineResponse = cached.marine;
    } else {
      // 3. Perform API Requests in parallel with timeout and resilient fault-tolerance
      const [weatherSettled, marineSettled] = await Promise.allSettled([
        axios.get(this.WEATHER_API_URL, {
          params: {
            latitude: latitudes,
            longitude: longitudes,
            hourly: 'wind_speed_10m,wind_direction_10m',
            forecast_days: weatherForecastDays,
            cell_selection: 'sea'
          },
          timeout: 8000
        }),
        axios.get(this.MARINE_API_URL, {
          params: {
            latitude: latitudes,
            longitude: longitudes,
            hourly: 'wave_height,wave_direction,ocean_current_velocity,ocean_current_direction',
            forecast_days: marineForecastDays,
            cell_selection: 'sea'
          },
          timeout: 8000
        })
      ]);

      if (weatherSettled.status === 'fulfilled') {
        weatherResponse = weatherSettled.value.data;
      } else {
        console.warn('Open-Meteo Weather API warning/error:', weatherSettled.reason?.message || weatherSettled.reason);
      }

      if (marineSettled.status === 'fulfilled') {
        marineResponse = marineSettled.value.data;
      } else {
        console.warn('Open-Meteo Marine API warning/error:', marineSettled.reason?.message || marineSettled.reason);
      }

      // If both completely failed and neither gave data, fail gracefully per contract
      if (!weatherResponse && !marineResponse) {
        const primaryError = (weatherSettled as any).reason || (marineSettled as any).reason;
        console.error('Open-Meteo API Error:', primaryError);
        throw new Error('Failed to fetch environmental data from Open-Meteo');
      }

      // Store in memory cache
      OpenMeteoEnvironmentalProvider.cache.set(cacheKey, {
        timestamp: now,
        weather: weatherResponse,
        marine: marineResponse,
      });

      // Prune cache if it exceeds 100 entries
      if (OpenMeteoEnvironmentalProvider.cache.size > 100) {
        const firstKey = OpenMeteoEnvironmentalProvider.cache.keys().next().value;
        if (firstKey) OpenMeteoEnvironmentalProvider.cache.delete(firstKey);
      }
    }

    // 4. Normalize
    const normalizedPoints: EnvironmentalPoint[] = [];

    // Open-Meteo returns an array of objects if multiple coordinates are passed, 
    // OR a single object if only 1 coordinate is passed.
    const weatherList = Array.isArray(weatherResponse) ? weatherResponse : [weatherResponse];
    const marineList = Array.isArray(marineResponse) ? marineResponse : [marineResponse];

    for (let i = 0; i < sampledPoints.length; i++) {
      const sample = sampledPoints[i];
      const wData = weatherList[i]?.hourly;
      const mData = marineList[i]?.hourly;

      const point: EnvironmentalPoint = {
        latitude: sample.lat,
        longitude: sample.lon,
        timestamp: sample.timestamp.toISOString(),
      };

      // Match time for weather (16 days)
      if (wData && wData.time) {
        const timeIndex = this.findClosestTimeIndex(wData.time, sample.timestamp);
        if (timeIndex !== -1) {
          point.windSpeed = wData.wind_speed_10m[timeIndex] ?? undefined;
          point.windDirection = wData.wind_direction_10m[timeIndex] ?? undefined;
        }
      }

      // Match time for marine (8 days)
      if (mData && mData.time) {
        const timeIndex = this.findClosestTimeIndex(mData.time, sample.timestamp);
        if (timeIndex !== -1) {
          point.waveHeight = mData.wave_height[timeIndex] ?? undefined;
          point.waveDirection = mData.wave_direction[timeIndex] ?? undefined;
          point.oceanCurrentVelocity = mData.ocean_current_velocity[timeIndex] ?? undefined;
          point.oceanCurrentDirection = mData.ocean_current_direction[timeIndex] ?? undefined;
        }
      }

      // Climatology Fallback for Horizon > 8-10 Days or unmasked ocean voids
      const forecastLimitMs = 8 * 86400000;
      const timeSinceDepMs = sample.timestamp.getTime() - departureTime.getTime();
      let isClimatology = false;

      if (
        timeSinceDepMs > forecastLimitMs ||
        point.waveHeight === undefined ||
        point.oceanCurrentVelocity === undefined ||
        point.windSpeed === undefined
      ) {
        const clim = this.getSeasonalClimatology(sample.lat, sample.lon, sample.timestamp);
        if (point.waveHeight === undefined || timeSinceDepMs > forecastLimitMs) {
          point.waveHeight = clim.waveHeight;
          point.waveDirection = clim.waveDirection;
          isClimatology = true;
        }
        if (point.oceanCurrentVelocity === undefined || timeSinceDepMs > forecastLimitMs) {
          point.oceanCurrentVelocity = clim.oceanCurrentVelocity;
          point.oceanCurrentDirection = clim.oceanCurrentDirection;
          isClimatology = true;
        }
        if (point.windSpeed === undefined) {
          point.windSpeed = clim.windSpeed;
          point.windDirection = clim.windDirection;
          isClimatology = true;
        }
      }
      point.isClimatology = isClimatology;

      // Calculate local bearing
      let localBearing: number | null = null;
      if (i < sampledPoints.length - 1) {
        localBearing = calculateBearing(sample.lat, sample.lon, sampledPoints[i+1].lat, sampledPoints[i+1].lon);
      } else if (i > 0) {
        localBearing = calculateBearing(sampledPoints[i-1].lat, sampledPoints[i-1].lon, sample.lat, sample.lon);
      }

      // Phase 6 Derived Fields
      point.seaState = deriveSeaState(point.waveHeight);
      point.alongTrackCurrent = calculateAlongTrackCurrent(point.oceanCurrentVelocity, point.oceanCurrentDirection, localBearing);
      point.stormFlag = deriveStormFlag(point.windSpeed, point.waveHeight);
      point.weatherRiskLevel = deriveWeatherRiskLevel(point.stormFlag, point.windSpeed, point.waveHeight, point.alongTrackCurrent);
      point.visibility = null;

      normalizedPoints.push(point);
    }

    return {
      points: normalizedPoints,
      rawData: { weatherResponse, marineResponse }
    };
  }

  private sampleRoute(
    geometry: GeoJSON.LineString, 
    totalDistanceM: number, 
    totalDurationMs: number, 
    departureTime: Date
  ): { lat: number, lon: number, distanceM: number, timestamp: Date }[] {
    const coords = geometry.coordinates;
    if (!coords || coords.length === 0) return [];

    const numSamples = Math.min(this.MAX_SAMPLES, coords.length);
    const intervalM = totalDistanceM / Math.max(1, numSamples - 1);

    const samples: { lat: number, lon: number, distanceM: number, timestamp: Date }[] = [];
    
    // Always include start
    samples.push({
      lat: coords[0][1],
      lon: coords[0][0],
      distanceM: 0,
      timestamp: new Date(departureTime.getTime())
    });

    if (coords.length === 1) return samples;

    let currentDistanceM = 0;
    let nextTargetDistanceM = intervalM;
    let sampleCount = 1;

    for (let i = 0; i < coords.length - 1; i++) {
      const p1 = coords[i];
      const p2 = coords[i + 1];
      const segmentDistM = this.haversineDistance(p1[1], p1[0], p2[1], p2[0]);

      while (currentDistanceM + segmentDistM >= nextTargetDistanceM && sampleCount < numSamples - 1) {
        const ratio = (nextTargetDistanceM - currentDistanceM) / segmentDistM;
        const interpLon = p1[0] + (p2[0] - p1[0]) * ratio;
        const interpLat = p1[1] + (p2[1] - p1[1]) * ratio;
        
        const timestampMs = departureTime.getTime() + (nextTargetDistanceM / totalDistanceM) * totalDurationMs;
        
        samples.push({
          lat: interpLat,
          lon: interpLon,
          distanceM: nextTargetDistanceM,
          timestamp: new Date(timestampMs)
        });

        nextTargetDistanceM += intervalM;
        sampleCount++;
      }
      currentDistanceM += segmentDistM;
    }

    // Always include end
    const lastCoord = coords[coords.length - 1];
    samples.push({
      lat: lastCoord[1],
      lon: lastCoord[0],
      distanceM: totalDistanceM,
      timestamp: new Date(departureTime.getTime() + totalDurationMs)
    });

    return samples;
  }

  private findClosestTimeIndex(timeArray: string[], targetTime: Date): number {
    const targetMs = targetTime.getTime();
    let minDiff = Infinity;
    let bestIndex = -1;

    for (let i = 0; i < timeArray.length; i++) {
      const tMs = new Date(timeArray[i]).getTime();
      const diff = Math.abs(tMs - targetMs);
      if (diff < minDiff) {
        minDiff = diff;
        bestIndex = i;
      } else if (diff > minDiff) {
        // Since array is sorted, if diff starts increasing, we found the closest
        break;
      }
    }

    // If the closest time is more than 2 hours away, consider it out of horizon/missing.
    if (minDiff > 2 * 60 * 60 * 1000) {
      return -1;
    }

    return bestIndex;
  }

  private haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371e3; // meters
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
    const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
      Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
  }

  /**
   * Provides historical seasonal oceanographic normals (climatology)
   * for waypoints beyond the Open-Meteo 8-10 day live forecast horizon
   * or where coastal/high-seas marine data is unmasked.
   */
  private getSeasonalClimatology(lat: number, lon: number, date: Date): {
    waveHeight: number;
    waveDirection: number;
    oceanCurrentVelocity: number;
    oceanCurrentDirection: number;
    windSpeed: number;
    windDirection: number;
  } {
    const month = date.getUTCMonth(); // 0 = Jan, 6 = Jul, etc.
    const isSummer = month >= 5 && month <= 8;
    const isWinter = month === 11 || month <= 2;

    // 1. Strait of Malacca / SE Asia (Lat 0-10, Lon 95-105)
    if (lat >= -5 && lat <= 12 && lon >= 95 && lon <= 110) {
      return {
        waveHeight: 0.9,
        waveDirection: 210,
        oceanCurrentVelocity: 0.7,
        oceanCurrentDirection: 310,
        windSpeed: 10.0,
        windDirection: 200,
      };
    }

    // 2. Northern Indian Ocean / Arabian Sea (Lat 5-25, Lon 55-95)
    if (lat >= 5 && lat <= 25 && lon >= 55 && lon <= 95) {
      const hs = isSummer ? 2.8 : 1.4;
      const windKts = isSummer ? 22.0 : 12.0;
      const curKts = isSummer ? 1.2 : 0.6;
      const curDir = isSummer ? 80 : 250;
      return {
        waveHeight: hs,
        waveDirection: isSummer ? 225 : 45,
        oceanCurrentVelocity: curKts,
        oceanCurrentDirection: curDir,
        windSpeed: windKts,
        windDirection: isSummer ? 225 : 45,
      };
    }

    // 3. Red Sea & Suez approaches (Lat 12-30, Lon 32-45)
    if (lat >= 12 && lat <= 30 && lon >= 32 && lon <= 45) {
      return {
        waveHeight: 1.2,
        waveDirection: 330,
        oceanCurrentVelocity: 0.4,
        oceanCurrentDirection: 150,
        windSpeed: 14.0,
        windDirection: 330,
      };
    }

    // 4. Mediterranean Sea (Lat 30-45, Lon -5-35)
    if (lat >= 30 && lat <= 45 && lon >= -5 && lon <= 35) {
      const hs = isWinter ? 1.8 : 1.1;
      return {
        waveHeight: hs,
        waveDirection: 280,
        oceanCurrentVelocity: 0.5,
        oceanCurrentDirection: 90,
        windSpeed: isWinter ? 16.0 : 11.0,
        windDirection: 290,
      };
    }

    // 5. English Channel / North Sea / Atlantic Approaches (Lat 45-60, Lon -15-10)
    if (lat >= 45 && lat <= 60 && lon >= -15 && lon <= 10) {
      const hs = isWinter ? 3.2 : 1.8;
      return {
        waveHeight: hs,
        waveDirection: 245,
        oceanCurrentVelocity: 0.9,
        oceanCurrentDirection: 60,
        windSpeed: isWinter ? 22.0 : 14.0,
        windDirection: 240,
      };
    }

    // Global ocean baseline default
    return {
      waveHeight: 1.5,
      waveDirection: 220,
      oceanCurrentVelocity: 0.5,
      oceanCurrentDirection: 90,
      windSpeed: 13.0,
      windDirection: 230,
    };
  }
}
