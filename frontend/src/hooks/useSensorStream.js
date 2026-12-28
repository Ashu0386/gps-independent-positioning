import { useCallback, useEffect, useRef, useState } from 'react';
import { haversineMeters, isValidCoord } from '../utils/geo';

const MAX_RECONNECT_ATTEMPTS = 5;
const MAX_PATH_POINTS = 5000;
const MIN_POINT_DISTANCE_M = 0.3;

const MOCK_ORIGIN = { lat: 28.6139, lng: 77.209 };

const round = (value, decimals = 4) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

const getDefaultWsUrl = () => {
  if (import.meta.env.VITE_WS_URL) {
    return import.meta.env.VITE_WS_URL;
  }
  if (typeof window === 'undefined') {
    return 'ws://localhost:8000/ws/sensors';
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.hostname}:8000/ws/sensors`;
};

const INITIAL_SENSORS = {
  accelerometer: null,
  linearAcceleration: null,
  gyroscope: null,
  orientation: null,
  gps: null,
  lastUpdated: null,
};

const INITIAL_STATUS = {
  motion: 'idle', // idle | active | denied | unsupported | mock
  orientation: 'idle', // idle | active | denied | unsupported | mock
  gps: 'idle', // idle | waiting | active | denied | unsupported | error | mock | outage
  ws: 'disconnected', // disconnected | connecting | connected | error
};

const INITIAL_STATS = {
  packetsSent: 0,
  acksReceived: 0,
  positionUpdates: 0,
  outageFramesSent: 0,
  rttMs: null,
};

function appendPathPoint(prev, nextPoint) {
  if (!isValidCoord(nextPoint)) return prev;
  const last = prev[prev.length - 1];
  if (last) {
    const dist = haversineMeters(last, nextPoint);
    if (dist !== null && dist < MIN_POINT_DISTANCE_M) {
      return prev;
    }
  }
  const updated = [...prev, nextPoint];
  if (updated.length > MAX_PATH_POINTS) {
    return updated.slice(updated.length - MAX_PATH_POINTS);
  }
  return updated;
}

/**
 * Generates one synthetic walk step (loop path + mild IMU motion) for desktop
 * testing when a smartphone/HTTPS tunnel isn't available.
 * When `gpsOutage` is true, IMU frames keep streaming and the estimated path
 * drifts slightly more to visualize dead reckoning without GPS corrections.
 */
function buildMockStep(stepIndex, gpsOutage = false) {
  const angle = stepIndex * 0.045;
  const radiusLat = 0.00045; // ~50m loop
  const radiusLng = 0.00052;

  const lat = MOCK_ORIGIN.lat + Math.sin(angle) * radiusLat;
  const lng = MOCK_ORIGIN.lng + Math.sin(angle * 2) * radiusLng * 0.6;

  // Tangent heading approximation
  const dLat = Math.cos(angle) * radiusLat;
  const dLng = Math.cos(angle * 2) * 2 * radiusLng * 0.6;
  const heading = (Math.atan2(dLng, dLat) * (180 / Math.PI) + 360) % 360;

  // Slightly larger deterministic drift during simulated GPS outage
  const driftScale = gpsOutage ? 2.4 : 1.0;
  const driftLat =
    (0.00003 * Math.sin(angle * 0.7) + stepIndex * 0.0000003) * driftScale;
  const driftLng =
    (0.00004 * Math.cos(angle * 0.5) - stepIndex * 0.0000002) * driftScale;

  const stridePhase = stepIndex * 0.8;

  return {
    sensors: {
      accelerometer: {
        x: round(0.35 * Math.sin(stridePhase), 3),
        y: round(9.81 + 1.4 * Math.abs(Math.sin(stridePhase)), 3),
        z: round(0.6 * Math.cos(stridePhase), 3),
      },
      linearAcceleration: {
        x: round(0.35 * Math.sin(stridePhase), 3),
        y: round(1.4 * Math.abs(Math.sin(stridePhase)), 3),
        z: round(0.6 * Math.cos(stridePhase), 3),
      },
      gyroscope: {
        alpha: round(12 * Math.sin(angle * 0.6), 2),
        beta: round(4 * Math.cos(stridePhase), 2),
        gamma: round(3 * Math.sin(stridePhase), 2),
      },
      orientation: {
        alpha: round((360 - heading) % 360, 2),
        beta: round(15 + 2 * Math.sin(stridePhase), 2),
        gamma: round(1.5 * Math.cos(stridePhase), 2),
        compass_heading: round(heading, 2),
      },
      gps: {
        lat: round(lat, 7),
        lng: round(lng, 7),
        accuracy: round(3.8 + 0.8 * Math.abs(Math.sin(angle)), 2),
        speed: round(1.35 + 0.15 * Math.sin(stridePhase), 2),
        heading: round(heading, 2),
        altitude: 216.0,
      },
      lastUpdated: Date.now(),
    },
    simulatedEstimate: {
      lat: round(lat + driftLat, 7),
      lng: round(lng + driftLng, 7),
      heading: round(heading, 2),
      speed: round(1.32 + 0.1 * Math.cos(stridePhase), 2),
      step_count: Math.floor(stepIndex / 3),
      timestamp: Date.now(),
      source: 'mock',
    },
  };
}

/**
 * Streams smartphone accelerometer, gyroscope, orientation, and GPS data
 * over WebSocket to the FastAPI backend, tracks acks + RTT, keeps the screen
 * awake during walks, supports live GPS outage simulation (`gpsEnabled`),
 * records Ground Truth + Estimated paths, and logs outage transition events.
 *
 * Must be started from a user gesture (button click) so iOS 13+ Safari
 * allows DeviceMotionEvent / DeviceOrientationEvent permission prompts.
 */
export function useSensorStream({
  wsUrl = getDefaultWsUrl(),
  sampleRateHz = 10,
  gpsEnabled = true,
} = {}) {
  const [isStreaming, setIsStreaming] = useState(false);
  const [isMockMode, setIsMockMode] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [status, setStatus] = useState(INITIAL_STATUS);
  const [sensors, setSensors] = useState(INITIAL_SENSORS);
  const [stats, setStats] = useState(INITIAL_STATS);
  const [groundTruthPath, setGroundTruthPath] = useState([]);
  const [estimatedPath, setEstimatedPath] = useState([]);
  const [latestEstimate, setLatestEstimate] = useState(null);
  const [outageEvents, setOutageEvents] = useState([]);
  const [outageStartedAt, setOutageStartedAt] = useState(null);
  const [lastServerMessage, setLastServerMessage] = useState(null);
  const [error, setError] = useState(null);

  const isSecureContext =
    typeof window !== 'undefined' ? window.isSecureContext : false;

  const isStreamingRef = useRef(false);
  const isMockModeRef = useRef(false);
  const hasRealBackendEstimateRef = useRef(false);
  const mockStepRef = useRef(0);
  const gpsEnabledRef = useRef(gpsEnabled);
  const wsUrlRef = useRef(wsUrl);
  const wsRef = useRef(null);
  const geoWatchIdRef = useRef(null);
  const sendIntervalRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const reconnectAttemptsRef = useRef(0);
  const wakeLockRef = useRef(null);
  const statsRef = useRef(INITIAL_STATS);
  const sensorsRef = useRef(INITIAL_SENSORS);
  const lastKnownGpsRef = useRef(null);
  const lastKnownEstimateRef = useRef(null);
  const outageStartedAtRef = useRef(null);

  const clearGeoWatcher = useCallback(() => {
    if (geoWatchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(geoWatchIdRef.current);
      geoWatchIdRef.current = null;
    }
  }, []);

  const startGeoWatcher = useCallback(() => {
    if (isMockModeRef.current || !isStreamingRef.current) return;
    if (!('geolocation' in navigator)) {
      setStatus((prev) => ({ ...prev, gps: 'unsupported' }));
      return;
    }
    if (geoWatchIdRef.current !== null) return;

    setStatus((prev) => ({ ...prev, gps: 'waiting' }));
    geoWatchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        if (!gpsEnabledRef.current) return;
        const { latitude, longitude, accuracy, speed, heading, altitude } =
          position.coords;
        const gpsFix = {
          lat: round(latitude, 7),
          lng: round(longitude, 7),
          accuracy: round(accuracy, 2),
          speed: round(speed, 2),
          heading: round(heading, 2),
          altitude: round(altitude, 2),
        };
        sensorsRef.current = {
          ...sensorsRef.current,
          gps: gpsFix,
          lastUpdated: Date.now(),
        };
        lastKnownGpsRef.current = gpsFix;
        setGroundTruthPath((prev) =>
          appendPathPoint(prev, { lat: gpsFix.lat, lng: gpsFix.lng })
        );
        setStatus((prev) => ({ ...prev, gps: 'active' }));
      },
      (geoErr) => {
        const gpsState =
          geoErr.code === geoErr.PERMISSION_DENIED ? 'denied' : 'error';
        setStatus((prev) => ({ ...prev, gps: gpsState }));
        setError((prev) => prev || `GPS warning: ${geoErr.message}`);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 10000,
      }
    );
  }, []);

  // React to live GPS-outage toggle mid-stream (Day 5)
  useEffect(() => {
    const prevEnabled = gpsEnabledRef.current;
    gpsEnabledRef.current = gpsEnabled;

    if (!isStreamingRef.current || prevEnabled === gpsEnabled) return;

    const now = Date.now();
    const anchor = isValidCoord(lastKnownGpsRef.current)
      ? { lat: lastKnownGpsRef.current.lat, lng: lastKnownGpsRef.current.lng }
      : isValidCoord(lastKnownEstimateRef.current)
        ? {
            lat: lastKnownEstimateRef.current.lat,
            lng: lastKnownEstimateRef.current.lng,
          }
        : null;

    if (!gpsEnabled) {
      // Entering simulated GPS outage: stop GPS watcher & clear live gps field
      clearGeoWatcher();
      sensorsRef.current = {
        ...sensorsRef.current,
        gps: null,
        lastUpdated: now,
      };
      setSensors({ ...sensorsRef.current });
      setStatus((prev) => ({ ...prev, gps: 'outage' }));
      outageStartedAtRef.current = now;
      setOutageStartedAt(now);
      setOutageEvents((prev) => [
        ...prev,
        {
          id: `start-${now}`,
          type: 'outage_start',
          timestamp: now,
          lat: anchor?.lat ?? null,
          lng: anchor?.lng ?? null,
        },
      ]);
    } else {
      // Restoring GPS signal
      const durationSec =
        outageStartedAtRef.current !== null
          ? round((now - outageStartedAtRef.current) / 1000, 1)
          : null;
      outageStartedAtRef.current = null;
      setOutageStartedAt(null);
      setOutageEvents((prev) => [
        ...prev,
        {
          id: `end-${now}`,
          type: 'outage_end',
          timestamp: now,
          durationSec,
          lat: anchor?.lat ?? null,
          lng: anchor?.lng ?? null,
        },
      ]);
      if (isMockModeRef.current) {
        setStatus((prev) => ({ ...prev, gps: 'mock' }));
      } else {
        startGeoWatcher();
      }
    }
  }, [gpsEnabled, clearGeoWatcher, startGeoWatcher]);

  useEffect(() => {
    wsUrlRef.current = wsUrl;
  }, [wsUrl]);

  const requestWakeLock = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !('wakeLock' in navigator) ||
      typeof navigator.wakeLock.request !== 'function'
    ) {
      return;
    }
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener('release', () => {
        if (wakeLockRef.current === sentinel) {
          wakeLockRef.current = null;
          setWakeLockActive(false);
        }
      });
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    if (sentinel) {
      try {
        await sentinel.release();
      } catch {
        // Ignore already-released sentinel
      }
    }
    setWakeLockActive(false);
  }, []);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        isStreamingRef.current &&
        !wakeLockRef.current
      ) {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [requestWakeLock]);

  const handleDeviceMotion = useCallback((event) => {
    const acc = event.accelerationIncludingGravity;
    const lin = event.acceleration;
    const rot = event.rotationRate;

    sensorsRef.current = {
      ...sensorsRef.current,
      accelerometer: acc
        ? { x: round(acc.x), y: round(acc.y), z: round(acc.z) }
        : sensorsRef.current.accelerometer,
      linearAcceleration: lin
        ? { x: round(lin.x), y: round(lin.y), z: round(lin.z) }
        : sensorsRef.current.linearAcceleration,
      gyroscope: rot
        ? {
            alpha: round(rot.alpha),
            beta: round(rot.beta),
            gamma: round(rot.gamma),
          }
        : sensorsRef.current.gyroscope,
      lastUpdated: Date.now(),
    };
  }, []);

  const handleDeviceOrientation = useCallback((event) => {
    let compassHeading = null;
    if (typeof event.webkitCompassHeading === 'number') {
      compassHeading = round(event.webkitCompassHeading, 2);
    } else if (typeof event.alpha === 'number') {
      compassHeading = round((360 - event.alpha) % 360, 2);
    }

    sensorsRef.current = {
      ...sensorsRef.current,
      orientation: {
        alpha: round(event.alpha, 2),
        beta: round(event.beta, 2),
        gamma: round(event.gamma, 2),
        compass_heading: compassHeading,
      },
      lastUpdated: Date.now(),
    };
  }, []);

  const handleServerMessage = useCallback((rawData) => {
    let msg;
    try {
      msg = JSON.parse(rawData);
    } catch {
      setLastServerMessage({ raw: rawData });
      return;
    }

    setLastServerMessage(msg);

    if (msg?.type === 'ack') {
      const rttMs =
        typeof msg.timestamp === 'number'
          ? Math.max(0, Date.now() - msg.timestamp)
          : statsRef.current.rttMs;
      statsRef.current = {
        ...statsRef.current,
        acksReceived: statsRef.current.acksReceived + 1,
        rttMs,
      };
      setStats(statsRef.current);
      return;
    }

    if (msg?.type === 'position_update') {
      const pos = msg.estimated_position;
      if (isValidCoord(pos)) {
        // Switch away from mock preview path once real backend estimates arrive
        if (!hasRealBackendEstimateRef.current && isMockModeRef.current) {
          hasRealBackendEstimateRef.current = true;
          setEstimatedPath([{ lat: pos.lat, lng: pos.lng }]);
        } else {
          hasRealBackendEstimateRef.current = true;
          setEstimatedPath((prev) =>
            appendPathPoint(prev, { lat: pos.lat, lng: pos.lng })
          );
        }

        const est = {
          lat: pos.lat,
          lng: pos.lng,
          heading: msg.heading ?? null,
          speed: msg.speed ?? null,
          step_count: msg.step_count ?? null,
          drift_error_m: msg.drift_error_m ?? null,
          timestamp: msg.timestamp ?? Date.now(),
          source: 'backend',
        };
        lastKnownEstimateRef.current = est;
        setLatestEstimate(est);
      }

      statsRef.current = {
        ...statsRef.current,
        positionUpdates: statsRef.current.positionUpdates + 1,
      };
      setStats(statsRef.current);
    }
  }, []);

  const connectWebSocket = useCallback(() => {
    if (!isStreamingRef.current) return;

    const targetUrl = wsUrlRef.current?.trim();
    if (!targetUrl || !/^wss?:\/\//.test(targetUrl)) {
      setStatus((prev) => ({ ...prev, ws: 'error' }));
      setError('WebSocket URL must start with ws:// or wss://');
      return;
    }

    if (
      typeof window !== 'undefined' &&
      window.location.protocol === 'https:' &&
      targetUrl.startsWith('ws://')
    ) {
      setStatus((prev) => ({ ...prev, ws: 'error' }));
      setError(
        'Mixed content blocked: an HTTPS page must connect to a wss:// WebSocket URL.'
      );
      return;
    }

    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }

    setStatus((prev) => ({ ...prev, ws: 'connecting' }));

    let socket;
    try {
      socket = new WebSocket(targetUrl);
    } catch (err) {
      setStatus((prev) => ({ ...prev, ws: 'error' }));
      setError(`WebSocket error: ${err.message}`);
      return;
    }

    wsRef.current = socket;

    socket.onopen = () => {
      reconnectAttemptsRef.current = 0;
      setStatus((prev) => ({ ...prev, ws: 'connected' }));
      setError(null);
    };

    socket.onmessage = (event) => {
      handleServerMessage(event.data);
    };

    socket.onerror = () => {
      setStatus((prev) => ({ ...prev, ws: 'error' }));
    };

    socket.onclose = () => {
      if (!isStreamingRef.current) {
        setStatus((prev) => ({ ...prev, ws: 'disconnected' }));
        return;
      }

      if (reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS) {
        reconnectAttemptsRef.current += 1;
        const delayMs = Math.min(1000 * reconnectAttemptsRef.current, 5000);
        setStatus((prev) => ({ ...prev, ws: 'connecting' }));
        reconnectTimerRef.current = window.setTimeout(
          connectWebSocket,
          delayMs
        );
      } else {
        setStatus((prev) => ({ ...prev, ws: 'error' }));
        setError(
          `WebSocket disconnected after ${MAX_RECONNECT_ATTEMPTS} reconnect attempts.`
        );
      }
    };
  }, [handleServerMessage]);

  const clearPaths = useCallback(() => {
    setGroundTruthPath([]);
    setEstimatedPath([]);
    setLatestEstimate(null);
    setOutageEvents([]);
    lastKnownGpsRef.current = null;
    lastKnownEstimateRef.current = null;
    hasRealBackendEstimateRef.current = false;
  }, []);

  const stop = useCallback(() => {
    isStreamingRef.current = false;
    isMockModeRef.current = false;
    setIsStreaming(false);
    setIsMockMode(false);
    outageStartedAtRef.current = null;
    setOutageStartedAt(null);

    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    if (sendIntervalRef.current !== null) {
      window.clearInterval(sendIntervalRef.current);
      sendIntervalRef.current = null;
    }

    window.removeEventListener('devicemotion', handleDeviceMotion);
    window.removeEventListener('deviceorientation', handleDeviceOrientation);
    clearGeoWatcher();

    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }

    releaseWakeLock();
    reconnectAttemptsRef.current = 0;
    setStatus(INITIAL_STATUS);
  }, [
    clearGeoWatcher,
    handleDeviceMotion,
    handleDeviceOrientation,
    releaseWakeLock,
  ]);

  const requestMotionPermission = async () => {
    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      return 'unsupported';
    }
    if (typeof window.DeviceMotionEvent.requestPermission === 'function') {
      try {
        const result = await window.DeviceMotionEvent.requestPermission();
        return result === 'granted' ? 'active' : 'denied';
      } catch {
        return 'denied';
      }
    }
    return 'active';
  };

  const requestOrientationPermission = async () => {
    if (
      typeof window === 'undefined' ||
      !('DeviceOrientationEvent' in window)
    ) {
      return 'unsupported';
    }
    if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const result = await window.DeviceOrientationEvent.requestPermission();
        return result === 'granted' ? 'active' : 'denied';
      } catch {
        return 'denied';
      }
    }
    return 'active';
  };

  const start = useCallback(
    async ({ mock = false } = {}) => {
      if (isStreamingRef.current) return;

      setError(null);
      statsRef.current = INITIAL_STATS;
      setStats(INITIAL_STATS);
      setLastServerMessage(null);
      sensorsRef.current = INITIAL_SENSORS;
      setSensors(INITIAL_SENSORS);
      hasRealBackendEstimateRef.current = false;
      mockStepRef.current = 0;

      const startingOutage = !gpsEnabledRef.current;
      const startTime = Date.now();

      if (startingOutage) {
        outageStartedAtRef.current = startTime;
        setOutageStartedAt(startTime);
      } else {
        outageStartedAtRef.current = null;
        setOutageStartedAt(null);
      }

      if (mock) {
        isStreamingRef.current = true;
        isMockModeRef.current = true;
        setIsStreaming(true);
        setIsMockMode(true);
        setStatus((prev) => ({
          ...prev,
          motion: 'mock',
          orientation: 'mock',
          gps: startingOutage ? 'outage' : 'mock',
        }));
      } else {
        // 1. Request iOS 13+ sensor permissions synchronously inside the user gesture
        const [motionState, orientationState] = await Promise.all([
          requestMotionPermission(),
          requestOrientationPermission(),
        ]);

        isStreamingRef.current = true;
        isMockModeRef.current = false;
        setIsStreaming(true);
        setIsMockMode(false);

        if (motionState === 'active') {
          window.addEventListener('devicemotion', handleDeviceMotion);
        }
        if (orientationState === 'active') {
          window.addEventListener('deviceorientation', handleDeviceOrientation);
        }

        setStatus((prev) => ({
          ...prev,
          motion: motionState,
          orientation: orientationState,
          gps: startingOutage
            ? 'outage'
            : 'geolocation' in navigator
              ? 'waiting'
              : 'unsupported',
        }));

        if (motionState === 'denied') {
          setError(
            'Motion sensor permission denied. Enable Motion & Orientation access in browser settings.'
          );
        }

        // 2. Start high-accuracy GPS watcher unless outage simulation is active
        if (!startingOutage) {
          startGeoWatcher();
        }

        // Keep smartphone screen awake during walk tests when supported
        requestWakeLock();
      }

      // 3. Open WebSocket connection (works for both real and mock modes)
      connectWebSocket();

      // 4. Stream sensor_frame payloads & refresh UI snapshot at fixed interval
      const safeRateHz = Math.max(1, Math.min(50, sampleRateHz));
      const intervalMs = Math.round(1000 / safeRateHz);

      sendIntervalRef.current = window.setInterval(() => {
        const gpsOn = gpsEnabledRef.current;

        if (isMockModeRef.current) {
          const step = buildMockStep(mockStepRef.current, !gpsOn);
          mockStepRef.current += 1;

          sensorsRef.current = {
            ...step.sensors,
            gps: gpsOn ? step.sensors.gps : null,
          };

          if (gpsOn && isValidCoord(step.sensors.gps)) {
            lastKnownGpsRef.current = step.sensors.gps;
            setGroundTruthPath((prev) =>
              appendPathPoint(prev, {
                lat: step.sensors.gps.lat,
                lng: step.sensors.gps.lng,
              })
            );
          }

          if (!hasRealBackendEstimateRef.current) {
            const est = step.simulatedEstimate;
            lastKnownEstimateRef.current = est;
            setEstimatedPath((prev) =>
              appendPathPoint(prev, { lat: est.lat, lng: est.lng })
            );
            setLatestEstimate(est);
          }
        }

        const current = sensorsRef.current;
        setSensors({
          ...current,
          gps: gpsOn ? current.gps : null,
        });

        const socket = wsRef.current;
        if (socket && socket.readyState === WebSocket.OPEN) {
          const payload = {
            type: 'sensor_frame',
            timestamp: Date.now(),
            gps_enabled: gpsOn,
            accelerometer: current.accelerometer,
            linear_acceleration: current.linearAcceleration,
            gyroscope: current.gyroscope,
            orientation: current.orientation,
            gps: gpsOn ? current.gps : null,
          };

          socket.send(JSON.stringify(payload));
          statsRef.current = {
            ...statsRef.current,
            packetsSent: statsRef.current.packetsSent + 1,
            outageFramesSent: gpsOn
              ? statsRef.current.outageFramesSent
              : statsRef.current.outageFramesSent + 1,
          };
          setStats(statsRef.current);
        }
      }, intervalMs);
    },
    [
      connectWebSocket,
      handleDeviceMotion,
      handleDeviceOrientation,
      requestWakeLock,
      sampleRateHz,
      startGeoWatcher,
    ]
  );

  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  return {
    isStreaming,
    isMockMode,
    isSecureContext,
    wakeLockActive,
    status,
    sensors,
    stats,
    packetsSent: stats.packetsSent,
    groundTruthPath,
    estimatedPath,
    latestEstimate,
    lastKnownGps: lastKnownGpsRef.current,
    outageEvents,
    outageStartedAt,
    lastServerMessage,
    error,
    start,
    stop,
    clearPaths,
  };
}

export { getDefaultWsUrl };
