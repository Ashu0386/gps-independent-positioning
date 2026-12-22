import { useCallback, useEffect, useRef, useState } from 'react';

const MAX_RECONNECT_ATTEMPTS = 5;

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
  motion: 'idle', // idle | active | denied | unsupported
  orientation: 'idle', // idle | active | denied | unsupported
  gps: 'idle', // idle | waiting | active | denied | unsupported | error
  ws: 'disconnected', // disconnected | connecting | connected | error
};

/**
 * Streams smartphone accelerometer, gyroscope, orientation, and GPS data
 * over WebSocket to the FastAPI backend.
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
  const [status, setStatus] = useState(INITIAL_STATUS);
  const [sensors, setSensors] = useState(INITIAL_SENSORS);
  const [packetsSent, setPacketsSent] = useState(0);
  const [lastServerMessage, setLastServerMessage] = useState(null);
  const [error, setError] = useState(null);

  const isSecureContext =
    typeof window !== 'undefined' ? window.isSecureContext : false;

  const isStreamingRef = useRef(false);
  const gpsEnabledRef = useRef(gpsEnabled);
  const wsUrlRef = useRef(wsUrl);
  const wsRef = useRef(null);
  const geoWatchIdRef = useRef(null);
  const sendIntervalRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const reconnectAttemptsRef = useRef(0);
  const packetsSentRef = useRef(0);
  const sensorsRef = useRef(INITIAL_SENSORS);

  useEffect(() => {
    gpsEnabledRef.current = gpsEnabled;
  }, [gpsEnabled]);

  useEffect(() => {
    wsUrlRef.current = wsUrl;
  }, [wsUrl]);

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
      try {
        setLastServerMessage(JSON.parse(event.data));
      } catch {
        setLastServerMessage({ raw: event.data });
      }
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
  }, []);

  const stop = useCallback(() => {
    isStreamingRef.current = false;
    setIsStreaming(false);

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

    if (geoWatchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(geoWatchIdRef.current);
      geoWatchIdRef.current = null;
    }

    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }

    reconnectAttemptsRef.current = 0;
    setStatus(INITIAL_STATUS);
  }, [handleDeviceMotion, handleDeviceOrientation]);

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

  const start = useCallback(async () => {
    if (isStreamingRef.current) return;

    setError(null);
    packetsSentRef.current = 0;
    setPacketsSent(0);
    setLastServerMessage(null);
    sensorsRef.current = INITIAL_SENSORS;
    setSensors(INITIAL_SENSORS);

    // 1. Request iOS 13+ sensor permissions synchronously inside the user gesture
    const [motionState, orientationState] = await Promise.all([
      requestMotionPermission(),
      requestOrientationPermission(),
    ]);

    isStreamingRef.current = true;
    setIsStreaming(true);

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
      gps: 'geolocation' in navigator ? 'waiting' : 'unsupported',
    }));

    if (motionState === 'denied') {
      setError(
        'Motion sensor permission denied. Enable Motion & Orientation access in browser settings.'
      );
    }

    // 2. Start high-accuracy GPS watcher
    if ('geolocation' in navigator) {
      geoWatchIdRef.current = navigator.geolocation.watchPosition(
        (position) => {
          const { latitude, longitude, accuracy, speed, heading, altitude } =
            position.coords;
          sensorsRef.current = {
            ...sensorsRef.current,
            gps: {
              lat: round(latitude, 7),
              lng: round(longitude, 7),
              accuracy: round(accuracy, 2),
              speed: round(speed, 2),
              heading: round(heading, 2),
              altitude: round(altitude, 2),
            },
            lastUpdated: Date.now(),
          };
          setStatus((prev) => ({ ...prev, gps: 'active' }));
        },
        (geoErr) => {
          const gpsState = geoErr.code === geoErr.PERMISSION_DENIED
            ? 'denied'
            : 'error';
          setStatus((prev) => ({ ...prev, gps: gpsState }));
          setError((prev) => prev || `GPS warning: ${geoErr.message}`);
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 10000,
        }
      );
    }

    // 3. Open WebSocket connection
    connectWebSocket();

    // 4. Stream sensor_frame payloads & refresh UI snapshot at fixed interval
    const safeRateHz = Math.max(1, Math.min(50, sampleRateHz));
    const intervalMs = Math.round(1000 / safeRateHz);

    sendIntervalRef.current = window.setInterval(() => {
      const current = sensorsRef.current;
      setSensors({ ...current });

      const socket = wsRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) {
        const payload = {
          type: 'sensor_frame',
          timestamp: Date.now(),
          gps_enabled: gpsEnabledRef.current,
          accelerometer: current.accelerometer,
          linear_acceleration: current.linearAcceleration,
          gyroscope: current.gyroscope,
          orientation: current.orientation,
          gps: gpsEnabledRef.current ? current.gps : null,
        };

        socket.send(JSON.stringify(payload));
        packetsSentRef.current += 1;
        setPacketsSent(packetsSentRef.current);
      }
    }, intervalMs);
  }, [
    connectWebSocket,
    handleDeviceMotion,
    handleDeviceOrientation,
    sampleRateHz,
  ]);

  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  return {
    isStreaming,
    isSecureContext,
    status,
    sensors,
    packetsSent,
    lastServerMessage,
    error,
    start,
    stop,
  };
}

export { getDefaultWsUrl };
