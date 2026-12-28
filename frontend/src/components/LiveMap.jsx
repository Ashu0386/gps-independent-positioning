import { useEffect, useMemo, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import {
  Circle,
  CircleMarker,
  MapContainer,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from 'react-leaflet';
import { haversineMeters, isValidCoord, pathLengthMeters } from '../utils/geo';

const DEFAULT_CENTER = [28.6139, 77.209];
const DEFAULT_ZOOM = 18;

function toLatLngTuple(point) {
  return [point.lat, point.lng];
}

function MapController({ focusPoint, autoFollow, fitRequestId, allCoords }) {
  const map = useMap();
  const allCoordsRef = useRef(allCoords);
  allCoordsRef.current = allCoords;

  useEffect(() => {
    if (!autoFollow || !focusPoint) return;
    map.setView(focusPoint, Math.max(map.getZoom(), 18), {
      animate: true,
      duration: 0.35,
    });
  }, [map, focusPoint, autoFollow]);

  useEffect(() => {
    const coords = allCoordsRef.current;
    if (fitRequestId === 0 || coords.length === 0) return;
    if (coords.length === 1) {
      map.setView(coords[0], DEFAULT_ZOOM, { animate: true });
      return;
    }
    map.fitBounds(coords, { padding: [36, 36], maxZoom: 19 });
  }, [map, fitRequestId]);

  return null;
}

export default function LiveMap({
  groundTruthPath = [],
  estimatedPath = [],
  latestGps = null,
  lastKnownGps = null,
  latestEstimate = null,
  outageEvents = [],
  gpsEnabled = true,
  isMockMode = false,
  onClearPaths,
}) {
  const [autoFollow, setAutoFollow] = useState(true);
  const [fitRequestId, setFitRequestId] = useState(0);

  const gtLatLngs = useMemo(
    () => groundTruthPath.filter(isValidCoord).map(toLatLngTuple),
    [groundTruthPath]
  );

  const estLatLngs = useMemo(
    () => estimatedPath.filter(isValidCoord).map(toLatLngTuple),
    [estimatedPath]
  );

  const allCoords = useMemo(
    () => [...gtLatLngs, ...estLatLngs],
    [gtLatLngs, estLatLngs]
  );

  const lastGt =
    groundTruthPath.length > 0
      ? groundTruthPath[groundTruthPath.length - 1]
      : null;
  const lastEst =
    estimatedPath.length > 0
      ? estimatedPath[estimatedPath.length - 1]
      : null;

  // During a GPS outage follow the moving Estimated Path so the map keeps tracking
  const focusPoint = useMemo(() => {
    if (!gpsEnabled && lastEst && isValidCoord(lastEst)) {
      return toLatLngTuple(lastEst);
    }
    if (lastGt && isValidCoord(lastGt)) return toLatLngTuple(lastGt);
    if (lastEst && isValidCoord(lastEst)) return toLatLngTuple(lastEst);
    return null;
  }, [gpsEnabled, lastGt, lastEst]);

  const driftErrorM = useMemo(() => {
    if (typeof latestEstimate?.drift_error_m === 'number') {
      return latestEstimate.drift_error_m;
    }
    return haversineMeters(lastGt, lastEst);
  }, [latestEstimate, lastGt, lastEst]);

  const gtDistanceM = useMemo(
    () => pathLengthMeters(groundTruthPath),
    [groundTruthPath]
  );
  const estDistanceM = useMemo(
    () => pathLengthMeters(estimatedPath),
    [estimatedPath]
  );

  const validOutageMarkers = useMemo(
    () => outageEvents.filter((ev) => isValidCoord(ev)),
    [outageEvents]
  );

  const displayAccuracy = latestGps?.accuracy ?? lastKnownGps?.accuracy ?? null;
  const hasData = allCoords.length > 0;
  const estimateLabel =
    latestEstimate?.source === 'mock'
      ? 'Estimated (Demo)'
      : 'Estimated (Backend)';

  return (
    <section className="card map-card" aria-label="Live positioning map">
      <div className="map-header">
        <div>
          <h2>Live Map Dashboard</h2>
          <p className="muted-note map-subtitle">
            {driftErrorM !== null
              ? gpsEnabled
                ? `Current gap: ${driftErrorM.toFixed(1)} m`
                : `Distance from last GPS fix: ${driftErrorM.toFixed(1)} m`
              : 'Waiting for both GPS and estimated positions'}
          </p>
        </div>

        <div className="map-actions">
          <button
            type="button"
            className={`btn-chip ${autoFollow ? 'btn-chip-active' : ''}`}
            onClick={() => setAutoFollow((prev) => !prev)}
          >
            {autoFollow ? 'Follow: On' : 'Follow: Off'}
          </button>
          <button
            type="button"
            className="btn-chip"
            onClick={() => {
              setAutoFollow(false);
              setFitRequestId((id) => id + 1);
            }}
            disabled={!hasData}
          >
            Fit Paths
          </button>
          <button
            type="button"
            className="btn-chip"
            onClick={onClearPaths}
            disabled={!hasData}
          >
            Clear
          </button>
        </div>
      </div>

      <div className="map-shell">
        <MapContainer
          center={focusPoint || DEFAULT_CENTER}
          zoom={DEFAULT_ZOOM}
          className="leaflet-map"
          scrollWheelZoom
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={20}
          />

          <MapController
            focusPoint={focusPoint}
            autoFollow={autoFollow}
            fitRequestId={fitRequestId}
            allCoords={allCoords}
          />

          {/* Ground Truth path (raw GPS — blue solid) */}
          {gtLatLngs.length >= 2 && (
            <Polyline
              positions={gtLatLngs}
              pathOptions={{ color: '#3b82f6', weight: 4, opacity: 0.9 }}
            />
          )}

          {/* Start marker for Ground Truth */}
          {gtLatLngs.length > 0 && (
            <CircleMarker
              center={gtLatLngs[0]}
              radius={4}
              pathOptions={{
                color: '#1d4ed8',
                fillColor: '#93c5fd',
                fillOpacity: 1,
                weight: 2,
              }}
            >
              <Popup>Ground Truth start</Popup>
            </CircleMarker>
          )}

          {/* GPS accuracy circle (hidden during simulated outage) */}
          {gpsEnabled && lastGt && typeof displayAccuracy === 'number' && (
            <Circle
              center={toLatLngTuple(lastGt)}
              radius={displayAccuracy}
              pathOptions={{
                color: '#3b82f6',
                fillColor: '#3b82f6',
                fillOpacity: 0.1,
                weight: 1,
              }}
            />
          )}

          {/* Drift gap connector line between last GPS fix and current estimate */}
          {lastGt && lastEst && (
            <Polyline
              positions={[toLatLngTuple(lastGt), toLatLngTuple(lastEst)]}
              pathOptions={{
                color: '#f59e0b',
                weight: 2,
                opacity: 0.85,
                dashArray: '4 6',
              }}
            />
          )}

          {/* Current or last-known Ground Truth GPS marker */}
          {lastGt && (
            <CircleMarker
              center={toLatLngTuple(lastGt)}
              radius={7}
              pathOptions={
                gpsEnabled
                  ? {
                      color: '#ffffff',
                      fillColor: '#2563eb',
                      fillOpacity: 1,
                      weight: 2,
                    }
                  : {
                      color: '#f59e0b',
                      fillColor: '#1e293b',
                      fillOpacity: 0.85,
                      weight: 3,
                    }
              }
            >
              <Popup>
                <strong>
                  {gpsEnabled
                    ? 'Ground Truth (GPS)'
                    : 'Last GPS fix before outage'}
                </strong>
                <br />
                {lastGt.lat.toFixed(6)}, {lastGt.lng.toFixed(6)}
                {displayAccuracy != null && (
                  <>
                    <br />±{displayAccuracy.toFixed(1)} m
                  </>
                )}
              </Popup>
            </CircleMarker>
          )}

          {/* Estimated Path (dead reckoning — red dashed) */}
          {estLatLngs.length >= 2 && (
            <Polyline
              positions={estLatLngs}
              pathOptions={{
                color: '#ef4444',
                weight: 4,
                opacity: 0.9,
                dashArray: '8 6',
              }}
            />
          )}

          {/* Start marker for Estimated Path */}
          {estLatLngs.length > 0 && (
            <CircleMarker
              center={estLatLngs[0]}
              radius={4}
              pathOptions={{
                color: '#b91c1c',
                fillColor: '#fca5a5',
                fillOpacity: 1,
                weight: 2,
              }}
            >
              <Popup>{estimateLabel} start</Popup>
            </CircleMarker>
          )}

          {/* Outage start / end transition markers */}
          {validOutageMarkers.map((ev) => (
            <CircleMarker
              key={ev.id}
              center={[ev.lat, ev.lng]}
              radius={5}
              pathOptions={{
                color: ev.type === 'outage_start' ? '#d97706' : '#16a34a',
                fillColor: ev.type === 'outage_start' ? '#fbbf24' : '#4ade80',
                fillOpacity: 0.95,
                weight: 2,
              }}
            >
              <Popup>
                <strong>
                  {ev.type === 'outage_start'
                    ? 'GPS Loss Started'
                    : 'GPS Restored'}
                </strong>
                <br />
                {new Date(ev.timestamp).toLocaleTimeString()}
                {ev.durationSec != null && (
                  <>
                    <br />
                    Outage: {ev.durationSec}s
                  </>
                )}
              </Popup>
            </CircleMarker>
          ))}

          {/* Current Estimated Position marker */}
          {lastEst && (
            <CircleMarker
              center={toLatLngTuple(lastEst)}
              radius={7}
              pathOptions={{
                color: '#ffffff',
                fillColor: '#dc2626',
                fillOpacity: 1,
                weight: 2,
              }}
            >
              <Popup>
                <strong>{estimateLabel}</strong>
                <br />
                {lastEst.lat.toFixed(6)}, {lastEst.lng.toFixed(6)}
                {latestEstimate?.step_count != null && (
                  <>
                    <br />
                    Steps: {latestEstimate.step_count}
                  </>
                )}
              </Popup>
            </CircleMarker>
          )}
        </MapContainer>

        {!hasData && (
          <div className="map-empty">
            Start Sensor Stream on your phone or tap{' '}
            <strong>Simulate Walk</strong> to preview Ground Truth (blue) vs
            Estimated Path (red).
          </div>
        )}

        <div className="map-badges">
          {!gpsEnabled && (
            <div className="map-badge map-badge-outage">GPS OUTAGE ACTIVE</div>
          )}
          {isMockMode && latestEstimate?.source === 'mock' && (
            <div className="map-badge map-badge-demo">
              DEMO PATH — simulated drift
            </div>
          )}
        </div>
      </div>

      <div className="map-legend">
        <div className="legend-item">
          <span className="swatch swatch-blue" />
          <span>
            Ground Truth: <strong className="mono">{gtLatLngs.length}</strong>{' '}
            pts ({gtDistanceM.toFixed(0)} m)
          </span>
        </div>
        <div className="legend-item">
          <span className="swatch swatch-red" />
          <span>
            {estimateLabel}:{' '}
            <strong className="mono">{estLatLngs.length}</strong> pts (
            {estDistanceM.toFixed(0)} m)
          </span>
        </div>
        <div className="legend-item">
          <span className="swatch swatch-amber" />
          <span>Drift gap line</span>
        </div>
      </div>

      <div className="metrics-strip mono" aria-label="Estimated path metrics">
        <div className="metric-box">
          <span>Est. Speed</span>
          <strong>
            {typeof latestEstimate?.speed === 'number'
              ? `${latestEstimate.speed.toFixed(2)} m/s`
              : '—'}
          </strong>
        </div>
        <div className="metric-box">
          <span>Heading</span>
          <strong>
            {typeof latestEstimate?.heading === 'number'
              ? `${latestEstimate.heading.toFixed(0)}°`
              : '—'}
          </strong>
        </div>
        <div className="metric-box">
          <span>Steps</span>
          <strong>{latestEstimate?.step_count ?? '—'}</strong>
        </div>
        <div className="metric-box">
          <span>Gap / Drift</span>
          <strong>
            {driftErrorM !== null ? `${driftErrorM.toFixed(1)} m` : '—'}
          </strong>
        </div>
      </div>
    </section>
  );
}
