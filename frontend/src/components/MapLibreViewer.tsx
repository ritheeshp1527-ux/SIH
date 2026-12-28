import React, { useEffect, useRef } from 'react';
import type { LiveVoyageResponse, NormalizedRoutePlan } from '../types/weatherIntelligence';

export interface MapLibreViewerProps {
  routePlan?: LiveVoyageResponse | null;
  selectedRouteId?: string | null;
  height?: string;
}

/**
 * Embedded MapLibre GL maritime route and weather vector viewer.
 * Dynamically imports maplibre-gl inside useEffect so SSR/Node test bundles stay safe.
 */
export const MapLibreViewer: React.FC<MapLibreViewerProps> = ({
  routePlan,
  selectedRouteId,
  height = '420px',
}) => {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const maplibreRef = useRef<any>(null);
  const latestPropsRef = useRef({ routePlan, selectedRouteId });
  latestPropsRef.current = { routePlan, selectedRouteId };

  useEffect(() => {
    if (typeof window === 'undefined' || mapRef.current || !mapContainer.current) return;

    let cancelled = false;
    let popup: any = null;

    (async () => {
      const maplibreglModule = await import('maplibre-gl');
      const maplibregl = (maplibreglModule as any).default || maplibreglModule;
      if (cancelled || !mapContainer.current) return;

      if (typeof maplibregl.setWorkerUrl === 'function') {
        maplibregl.setWorkerUrl('/maplibre-gl-worker.mjs');
      }

      maplibreRef.current = maplibregl;

      const geoapifyKey = (import.meta as any).env?.VITE_GEOAPIFY_API_KEY;
      const mapStyle: any = geoapifyKey
        ? `https://maps.geoapify.com/v1/styles/osm-bright/style.json?apiKey=${geoapifyKey}`
        : {
            version: 8,
            sources: {
              'osm-raster': {
                type: 'raster',
                tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
                tileSize: 256,
                attribution: '© OpenStreetMap contributors',
              },
              route: {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] },
              },
              'env-points': {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] },
              },
            },
            layers: [
              {
                id: 'osm-raster-layer',
                type: 'raster',
                source: 'osm-raster',
                minzoom: 0,
                maxzoom: 19,
              },
              {
                id: 'route-line',
                type: 'line',
                source: 'route',
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: {
                  'line-color': '#0284c7',
                  'line-width': 4,
                  'line-opacity': 0.9,
                },
              },
              {
                id: 'env-points-layer',
                type: 'circle',
                source: 'env-points',
                paint: {
                  'circle-radius': 5,
                  'circle-color': '#fcd34d',
                  'circle-opacity': 0.95,
                  'circle-stroke-width': 1.5,
                  'circle-stroke-color': '#0f172a',
                },
              },
            ],
          };

      const map = new maplibregl.Map({
        container: mapContainer.current,
        style: mapStyle,
        center: [45, 22],
        zoom: 2.2,
        attributionControl: false,
      });

      mapRef.current = map;
      map.addControl(new maplibregl.NavigationControl(), 'top-right');
      map.addControl(
        new maplibregl.AttributionControl({
          customAttribution: geoapifyKey
            ? '© <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a> | © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors'
            : '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
        }),
        'bottom-right'
      );

      const initLayersAndSync = () => {
        if (cancelled) return;
        try {
          if (!map.getSource('route')) {
            map.addSource('route', {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: [] },
            });
          }
          if (!map.getLayer('route-line')) {
            map.addLayer({
              id: 'route-line',
              type: 'line',
              source: 'route',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: {
                'line-color': '#0284c7',
                'line-width': 4,
                'line-opacity': 0.9,
              },
            });
          }
          if (!map.getSource('env-points')) {
            map.addSource('env-points', {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: [] },
            });
          }
          if (!map.getLayer('env-points-layer')) {
            map.addLayer({
              id: 'env-points-layer',
              type: 'circle',
              source: 'env-points',
              paint: {
                'circle-radius': 5,
                'circle-color': '#fcd34d',
                'circle-opacity': 0.95,
                'circle-stroke-width': 1.5,
                'circle-stroke-color': '#0f172a',
              },
            });
          }
        } catch (err) {
          console.warn('Base route/point layer init warning:', err);
        }

        // Sync route & environmental points immediately before optional wind-vector layer
        syncRouteData(
          map,
          maplibregl,
          latestPropsRef.current.routePlan,
          latestPropsRef.current.selectedRouteId
        );

        // Optional wind-vector symbol layer (isolated so it can never block route rendering)
        try {
          if (!map.hasImage('wind-arrow')) {
            const arrowSize = 48;
            const arrowCanvas = document.createElement('canvas');
            arrowCanvas.width = arrowSize;
            arrowCanvas.height = arrowSize;
            const ctx = arrowCanvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#ffffff';
              ctx.beginPath();
              ctx.moveTo(arrowSize / 2, 6);
              ctx.lineTo(arrowSize / 2 - 11, 22);
              ctx.lineTo(arrowSize / 2 - 4, 19);
              ctx.lineTo(arrowSize / 2 - 4, 42);
              ctx.lineTo(arrowSize / 2 + 4, 42);
              ctx.lineTo(arrowSize / 2 + 4, 19);
              ctx.lineTo(arrowSize / 2 + 11, 22);
              ctx.closePath();
              ctx.fill();

              const imgData = ctx.getImageData(0, 0, arrowSize, arrowSize);
              map.addImage('wind-arrow', imgData, { sdf: true });
            }
          }

          if (!map.getLayer('env-wind-layer')) {
            map.addLayer({
              id: 'env-wind-layer',
              type: 'symbol',
              source: 'env-points',
              filter: [
                'all',
                ['has', 'windSpeed'],
                ['!=', ['typeof', ['get', 'windSpeed']], 'null'],
                ['has', 'windDirection'],
                ['!=', ['typeof', ['get', 'windDirection']], 'null'],
              ],
              layout: {
                'icon-image': 'wind-arrow',
                'icon-rotate': ['+', ['to-number', ['get', 'windDirection'], 0], 180],
                'icon-rotation-alignment': 'map',
                'icon-allow-overlap': true,
                'icon-ignore-placement': true,
                'icon-size': [
                  'interpolate',
                  ['linear'],
                  ['to-number', ['get', 'windSpeed'], 0],
                  0, 0.45,
                  15, 0.65,
                  30, 0.85,
                  50, 1.15,
                ],
              },
              paint: {
                'icon-color': [
                  'interpolate',
                  ['linear'],
                  ['to-number', ['get', 'windSpeed'], 0],
                  0, '#4ade80',
                  15, '#facc15',
                  30, '#f97316',
                  50, '#ef4444',
                ],
                'icon-opacity': 0.95,
              },
            });
          }
        } catch (windErr) {
          console.warn('Wind vector layer skipped:', windErr);
        }
      };

      map.on('style.load', initLayersAndSync);
      map.on('load', initLayersAndSync);
      if (map.isStyleLoaded()) {
        initLayersAndSync();
      }

      popup = new maplibregl.Popup({
        closeButton: true,
        closeOnClick: false,
        maxWidth: '300px',
      });

      const formatVal = (val: any, unit: string) =>
        val !== undefined && val !== null ? `${val} ${unit}` : null;
      const renderRow = (label: string, valStr: string | null) => `
        <div class="env-popup-row">
          <span class="env-popup-label">${label}</span>
          <span class="env-popup-value ${!valStr ? 'na' : ''}">${valStr || 'N/A'}</span>
        </div>
      `;

      map.on('mouseenter', 'env-points-layer', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'env-points-layer', () => {
        map.getCanvas().style.cursor = '';
      });
      map.on('click', 'env-points-layer', (e: any) => {
        if (!e.features || e.features.length === 0) return;
        const feature = e.features[0];
        const props = feature.properties as any;
        const coordinates = (feature.geometry as any).coordinates.slice();

        while (Math.abs(e.lngLat.lng - coordinates[0]) > 180) {
          coordinates[0] += e.lngLat.lng > coordinates[0] ? 360 : -360;
        }

        const utcTime = props.timestamp ? new Date(props.timestamp).toUTCString() : '—';
        const isMarineMissing = props.waveHeight === undefined || props.waveHeight === null;
        const latNum = typeof props.latitude === 'number' ? props.latitude.toFixed(4) : props.latitude;
        const lonNum = typeof props.longitude === 'number' ? props.longitude.toFixed(4) : props.longitude;

        const htmlContent = `
          <div class="env-popup-header">Environmental Conditions</div>
          <div class="env-popup-time">${utcTime}</div>
          <div class="env-popup-time" style="margin-top:-14px; margin-bottom:14px;">Lat: ${latNum}, Lon: ${lonNum}</div>
          <div class="env-popup-section">
            <div class="env-popup-section-title">Wind</div>
            ${renderRow('Speed', formatVal(props.windSpeed, 'kts'))}
            ${renderRow('Direction', formatVal(props.windDirection, '°'))}
          </div>
          <div class="env-popup-section">
            <div class="env-popup-section-title">Waves</div>
            ${renderRow('Height', formatVal(props.waveHeight, 'm'))}
            ${renderRow('Direction', formatVal(props.waveDirection, '°'))}
            ${props.wavePeriod !== undefined && props.wavePeriod !== null ? renderRow('Period', formatVal(props.wavePeriod, 's')) : ''}
          </div>
          <div class="env-popup-section">
            <div class="env-popup-section-title">Ocean Current</div>
            ${renderRow('Velocity', formatVal(props.oceanCurrentVelocity, 'kts'))}
            ${renderRow('Direction', formatVal(props.oceanCurrentDirection, '°'))}
          </div>
          ${isMarineMissing ? '<span class="env-popup-note">Climatology fallback or beyond 8-day marine forecast horizon.</span>' : ''}
        `;

        popup.setLngLat(coordinates as [number, number]).setHTML(htmlContent).addTo(map);
      });
    })();

    return () => {
      cancelled = true;
      if (popup) popup.remove();
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreRef.current;
    if (!map || !maplibregl) return;

    const applyUpdate = () => syncRouteData(map, maplibregl, routePlan, selectedRouteId);
    if (map.isStyleLoaded() && map.getSource('route')) {
      applyUpdate();
    } else {
      map.once('style.load', applyUpdate);
    }
  }, [routePlan, selectedRouteId]);

  return (
    <div style={{ position: 'relative', width: '100%', height, borderRadius: 'var(--radius-sm)', overflow: 'hidden', border: '1px solid var(--border-subtle)' }}>
      <div ref={mapContainer} style={{ width: '100%', height: '100%' }} />
      <div className="map-legend">
        <div className="legend-title">Legend</div>
        <div className="legend-item">
          <div className="legend-swatch route" />
          <span className="legend-label">Maritime Route</span>
        </div>
        <div className="legend-item">
          <div className="legend-swatch point" />
          <span className="legend-label">Environmental Observation</span>
        </div>
        <div className="legend-item">
          <div className="legend-swatch wind-vector" style={{ fontSize: '16px', color: '#f59e0b', textAlign: 'center', width: '16px', fontWeight: 'bold' }}>↑</div>
          <span className="legend-label">Wind Vector</span>
        </div>
      </div>
    </div>
  );
};

function syncRouteData(
  map: any,
  maplibregl: any,
  routePlan?: LiveVoyageResponse | null,
  selectedRouteId?: string | null
) {
  if (!routePlan || !routePlan.routes || routePlan.routes.length === 0) return;

  const activeRoute: NormalizedRoutePlan | undefined =
    routePlan.routes.find((r) => r.id === selectedRouteId) ||
    routePlan.primary_route ||
    routePlan.routes.find((r) => r.is_primary) ||
    routePlan.routes[0];

  if (!activeRoute || !activeRoute.geometry) return;

  const routeSource = map.getSource('route');
  if (routeSource) {
    routeSource.setData({
      type: 'Feature',
      properties: {},
      geometry: activeRoute.geometry,
    });

    const rawCoords = (activeRoute.geometry as any).coordinates;
    const flatCoords: [number, number][] =
      (activeRoute.geometry as any).type === 'MultiLineString' && Array.isArray(rawCoords)
        ? rawCoords.flat()
        : Array.isArray(rawCoords)
        ? rawCoords
        : [];

    if (flatCoords.length > 0) {
      const bounds = new maplibregl.LngLatBounds(flatCoords[0], flatCoords[0]);
      for (const coord of flatCoords) {
        bounds.extend(coord);
      }
      map.fitBounds(bounds, { padding: 48, maxZoom: 6 });
    }
  }

  const pts = activeRoute.environmental_points || [];
  const pointsSource = map.getSource('env-points');
  if (pointsSource) {
    pointsSource.setData({
      type: 'FeatureCollection',
      features: pts.map((pt) => ({
        type: 'Feature',
        properties: {
          latitude: pt.latitude,
          longitude: pt.longitude,
          timestamp: pt.timestamp,
          windSpeed: pt.wind_speed_knots,
          windDirection: pt.wind_direction_deg,
          waveHeight: pt.significant_wave_height_m,
          waveDirection: pt.wave_direction_deg,
          wavePeriod: pt.wave_period_s,
          oceanCurrentVelocity: pt.ocean_current_velocity_knots,
          oceanCurrentDirection: pt.ocean_current_direction_deg,
        },
        geometry: {
          type: 'Point',
          coordinates: [pt.longitude, pt.latitude],
        },
      })),
    });
  }
}
