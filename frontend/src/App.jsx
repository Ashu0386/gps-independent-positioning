import { useState } from 'react';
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
  if (value === 'connecting' || value === 'waiting') return 'warn';
  if (value === 'denied' || value === 'error') return 'err';
  return 'muted';
};

export default function App() {
  const [wsUrl, setWsUrl] = useState(loadInitialWsUrl);
  const [sampleRateHz, setSampleRateHz] = useState(10);

  const {
    isStreaming,
    isSecureContext,
    status,
    sensors,
    packetsSent,
    lastServerMessage,
    error,
    start,
    stop,
  } = useSensorStream({ wsUrl, sampleRateHz });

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
        <p className="eyebrow">Day 1 · Sensor Stream</p>
        <h1>GPS-Independent Positioning</h1>
        <p className="subtitle">
          Reads smartphone IMU &amp; GPS sensors and streams JSON frames over
          WebSocket to FastAPI.
        </p>
      </header>

      {!isSecureContext && (
        <div className="banner banner-warn" role="alert">
          <strong>HTTPS required on phones.</strong> This page is not in a
          secure context — mobile browsers block motion, orientation, and GPS
          sensors over plain <code>http://</code>. Open it via Cloudflare Tunnel
          or ngrok.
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

        <div className="row">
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

          <div className="packet-counter">
            <span className="label">Packets Sent</span>
            <strong className="mono">{packetsSent}</strong>
          </div>
        </div>

        <button
          type="button"
          className={`btn ${isStreaming ? 'btn-stop' : 'btn-start'}`}
          onClick={isStreaming ? stop : start}
        >
          {isStreaming ? 'Stop Stream' : 'Start Sensor Stream'}
        </button>
      </section>

      <section className="status-grid" aria-label="Sensor and connection status">
        <StatusPill label="WebSocket" value={status.ws} />
        <StatusPill label="Motion" value={status.motion} />
        <StatusPill label="Orientation" value={status.orientation} />
        <StatusPill label="GPS" value={status.gps} />
      </section>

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
              <dt>Lat</dt>
              <dd>{fmt(gps?.lat, 6)}</dd>
            </div>
            <div>
              <dt>Lng</dt>
              <dd>{fmt(gps?.lng, 6)}</dd>
            </div>
            <div>
              <dt>Accuracy</dt>
              <dd>{gps?.accuracy != null ? `${fmt(gps.accuracy, 1)} m` : '—'}</dd>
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

function StatusPill({ label, value }) {
  return (
    <div className={`pill pill-${badgeTone(value)}`}>
      <span className="pill-label">{label}</span>
      <span className="pill-value">{value}</span>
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
