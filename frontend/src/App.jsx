import { useEffect, useState } from 'react';
import LiveMap from './components/LiveMap';
import { getDefaultWsUrl, useSensorStream } from './hooks/useSensorStream';

const WS_URL_STORAGE_KEY = 'gps_pos_ws_url';

const loadInitialWsUrl = () => {
  try {
    return localStorage.getItem(WS_URL_STORAGE_KEY) || getDefaultWsUrl();
  } catch {
    return getDefaultWsUrl();
  }
};

const fmt = (value, decimals = 3) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return value.toFixed(decimals);
};

const badgeTone = (value) => {
  if (value === 'connected' || value === 'active') return 'ok';
  if (value === 'connecting' || value === 'waiting' || value === 'mock') {
    return 'warn';
  }
  if (value === 'denied' || value === 'error' || value === 'outage') {
    return 'err';
  }
  return 'muted';
};

export default function App() {
  const [wsUrl, setWsUrl] = useState(loadInitialWsUrl);
  const [sampleRateHz, setSampleRateHz] = useState(10);
  const [gpsEnabled, setGpsEnabled] = useState(true);
  const [outageSeconds, setOutageSeconds] = useState(0);

  const {
    isStreaming,
    isMockMode,
    isSecureContext,
    wakeLockActive,
    status,
    sensors,
    stats,
    groundTruthPath,
    estimatedPath,
    latestEstimate,
    lastKnownGps,
    outageEvents,
    outageStartedAt,
    lastServerMessage,
    error,
    start,
    stop,
    clearPaths,
  } = useSensorStream({ wsUrl, sampleRateHz, gpsEnabled });

  useEffect(() => {
    if (outageStartedAt === null) {
      setOutageSeconds(0);
      return;
    }
    const tick = () => {
      setOutageSeconds(Math.max(0, Math.floor((Date.now() - outageStartedAt) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [outageStartedAt]);

  const handleWsUrlChange = (event) => {
    const next = event.target.value;
    setWsUrl(next);
    try {
      localStorage.setItem(WS_URL_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors in private browsing
    }
  };

  const { accelerometer, linearAcceleration, gyroscope, orientation, gps } =
    sensors;

  return (
    <main className="app">
      <header className="header">
        <p className="eyebrow">Day 4–5 · Dual-Path Map &amp; GPS Outage Control</p>
        <h1>GPS-Independent Positioning</h1>
        <p className="subtitle">
          Plots Ground Truth (blue) vs dead-reckoning Estimated Path (red) and
          lets you toggle simulated GPS loss live while IMU sensors keep
          streaming.
        </p>
      </header>

      {!isSecureContext && !isMockMode && (
        <div className="banner banner-warn" role="alert">
          <strong>HTTPS required on phones.</strong> This page is not in a
          secure context — mobile browsers block motion, orientation, and GPS
          sensors over plain <code>http://</code>. Open it via Cloudflare Tunnel
          or ngrok, or use <strong>Simulate Walk</strong> to test on desktop.
        </div>
      )}

      {!gpsEnabled && (
        <div className="banner banner-outage" role="status">
          <strong>Simulated GPS Loss Active.</strong> Outgoing frames send{' '}
          <code>gps_enabled: false</code> and <code>gps: null</code> while
          accelerometer, gyroscope, and orientation continue streaming.
          {isStreaming && (
            <>
              {' '}
              Outage: <strong className="mono">{outageSeconds}s</strong> ·
              IMU-only frames:{' '}
              <strong className="mono">{stats.outageFramesSent}</strong>
            </>
          )}
        </div>
      )}

      {error && (
        <div className="banner banner-err" role="alert">
          {error}
        </div>
      )}

      <section className="card controls">
        <label className="field">
          <span>WebSocket URL</span>
          <input
            type="url"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            value={wsUrl}
            onChange={handleWsUrlChange}
            disabled={isStreaming}
            placeholder="wss://your-backend-tunnel/ws/sensors"
          />
        </label>

        <div className="row controls-meta">
          <label className="field field-compact">
            <span>Rate</span>
            <select
              value={sampleRateHz}
              onChange={(e) => setSampleRateHz(Number(e.target.value))}
              disabled={isStreaming}
            >
              <option value={5}>5 Hz</option>
              <option value={10}>10 Hz</option>
              <option value={20}>20 Hz</option>
            </select>
          </label>

          <div className="stats-strip mono">
            <div className="stat-cell">
              <span>Sent</span>
              <strong>{stats.packetsSent}</strong>
            </div>
            <div className="stat-cell">
              <span>ACKs</span>
              <strong>{stats.acksReceived}</strong>
            </div>
            <div className="stat-cell">
              <span>RTT</span>
              <strong>
                {stats.rttMs !== null ? `${stats.rttMs}ms` : '—'}
              </strong>
            </div>
          </div>
        </div>

        <div className="btn-row">
          <button
            type="button"
            className={`btn ${isStreaming ? 'btn-stop' : 'btn-start'}`}
            onClick={() => (isStreaming ? stop() : start({ mock: false }))}
          >
            {isStreaming ? 'Stop Stream' : 'Start Sensor Stream'}
          </button>

          {!isStreaming && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => start({ mock: true })}
            >
              Simulate Walk
            </button>
          )}

          <button
            type="button"
            className={`btn ${gpsEnabled ? 'btn-outage' : 'btn-restore'}`}
            aria-pressed={!gpsEnabled}
            onClick={() => setGpsEnabled((prev) => !prev)}
          >
            {gpsEnabled ? 'Simulate GPS Loss' : 'Restore GPS Signal'}
          </button>
        </div>
      </section>

      <section className="status-grid" aria-label="Sensor and connection status">
        <StatusPill label="WebSocket" value={status.ws} />
        <StatusPill label="Motion" value={status.motion} />
        <StatusPill label="Orientation" value={status.orientation} />
        <StatusPill
          label="GPS"
          value={!gpsEnabled ? 'outage' : status.gps}
          displayValue={!gpsEnabled ? 'sim loss' : status.gps}
        />
        <StatusPill
          label="Wake Lock"
          value={wakeLockActive ? 'active' : 'idle'}
        />
      </section>

      <LiveMap
        groundTruthPath={groundTruthPath}
        estimatedPath={estimatedPath}
        latestGps={gps}
        lastKnownGps={lastKnownGps}
        latestEstimate={latestEstimate}
        outageEvents={outageEvents}
        gpsEnabled={gpsEnabled}
        isMockMode={isMockMode}
        onClearPaths={clearPaths}
      />

      {outageEvents.length > 0 && (
        <section className="card">
          <h2>GPS Outage Log</h2>
          <ul className="outage-log mono">
            {outageEvents
              .slice()
              .reverse()
              .slice(0, 6)
              .map((ev) => (
                <li key={ev.id}>
                  <span
                    className={`log-dot ${
                      ev.type === 'outage_start'
                        ? 'log-dot-amber'
                        : 'log-dot-green'
                    }`}
                  />
                  <span>
                    {new Date(ev.timestamp).toLocaleTimeString()} —{' '}
                    {ev.type === 'outage_start'
                      ? 'GPS loss started'
                      : `GPS restored${ev.durationSec != null ? ` (${ev.durationSec}s outage)` : ''}`}
                  </span>
                </li>
              ))}
          </ul>
        </section>
      )}

      <section className="readout-grid">
        <article className="card">
          <h2>Accelerometer (m/s²)</h2>
          <Triplet
            items={[
              ['X', fmt(accelerometer?.x)],
              ['Y', fmt(accelerometer?.y)],
              ['Z', fmt(accelerometer?.z)],
            ]}
          />
          <p className="muted-note">
            Linear: {fmt(linearAcceleration?.x, 2)},{' '}
            {fmt(linearAcceleration?.y, 2)}, {fmt(linearAcceleration?.z, 2)}
          </p>
        </article>

        <article className="card">
          <h2>Gyroscope (deg/s)</h2>
          <Triplet
            items={[
              ['α', fmt(gyroscope?.alpha)],
              ['β', fmt(gyroscope?.beta)],
              ['γ', fmt(gyroscope?.gamma)],
            ]}
          />
        </article>

        <article className="card">
          <h2>Orientation &amp; Compass (°)</h2>
          <Triplet
            items={[
              ['α', fmt(orientation?.alpha, 1)],
              ['β', fmt(orientation?.beta, 1)],
              ['γ', fmt(orientation?.gamma, 1)],
            ]}
          />
          <p className="muted-note">
            Heading: {fmt(orientation?.compass_heading, 1)}°
          </p>
        </article>

        <article className="card">
          <h2>GPS (Ground Truth)</h2>
          <dl className="kv-list mono">
            <div>
              <dt>Status</dt>
              <dd>{gpsEnabled ? 'Live' : 'Simulated Loss'}</dd>
            </div>
            <div>
              <dt>Lat</dt>
              <dd>{fmt(gps?.lat, 6)}</dd>
            </div>
            <div>
              <dt>Lng</dt>
              <dd>{fmt(gps?.lng, 6)}</dd>
            </div>
            <div>
              <dt>Accuracy</dt>
              <dd>
                {gps?.accuracy != null ? `${fmt(gps.accuracy, 1)} m` : '—'}
              </dd>
            </div>
            <div>
              <dt>Speed</dt>
              <dd>{gps?.speed != null ? `${fmt(gps.speed, 2)} m/s` : '—'}</dd>
            </div>
            <div>
              <dt>Heading</dt>
              <dd>{gps?.heading != null ? `${fmt(gps.heading, 1)}°` : '—'}</dd>
            </div>
          </dl>
        </article>
      </section>

      <section className="card">
        <h2>Last Backend Response</h2>
        <pre className="json-box mono">
          {lastServerMessage
            ? JSON.stringify(lastServerMessage, null, 2)
            : 'Waiting for server message…'}
        </pre>
      </section>
    </main>
  );
}

function StatusPill({ label, value, displayValue }) {
  return (
    <div className={`pill pill-${badgeTone(value)}`}>
      <span className="pill-label">{label}</span>
      <span className="pill-value">{displayValue || value}</span>
    </div>
  );
}

function Triplet({ items }) {
  return (
    <div className="triplet mono">
      {items.map(([axis, val]) => (
        <div key={axis} className="axis">
          <span>{axis}</span>
          <strong>{val}</strong>
        </div>
      ))}
    </div>
  );
}
