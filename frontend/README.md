# Frontend

- **Owner:** Ashu
- **Stack:** React 18 + Vite 6 + Leaflet (`react-leaflet` v4) + Browser Sensors + WebSockets

## Features (Days 1–5)

- **Day 1 — Sensor capture & streaming (`src/hooks/useSensorStream.js`):**
  - Reads accelerometer, linear acceleration, gyroscope, orientation/compass, and high-accuracy GPS.
  - Handles iOS 13+ `requestPermission()` prompts in parallel inside the user tap gesture.
  - Streams `sensor_frame` JSON payloads at 5 / 10 / 20 Hz with bounded reconnect backoff and HTTPS / mixed-content guards.
- **Day 2 — Backend sync & phone walk readiness:**
  - Tracks live `ack` count and round-trip latency (RTT in ms) matching Avi's FastAPI `/ws/sensors` response (`backend/main.py` PR #2).
  - Requests Screen Wake Lock during active walk tests (auto re-acquires on tab focus).
  - Adds **Simulate Walk** demo mode to test WebSocket streaming and map rendering on desktop without a phone/tunnel.
- **Days 3–4 — Interactive Leaflet map dashboard (`src/components/LiveMap.jsx`):**
  - Plots **Ground Truth** (raw GPS, blue solid polyline + start marker + accuracy circle) and **Estimated Path** (`position_update` from backend, red dashed polyline + start marker).
  - Draws an amber dotted **drift gap connector line** between the last GPS fix and current estimated position, plus **outage start/end markers** on the map.
  - Includes a compact metrics strip (**Est. Speed**, **Heading**, **Steps**, **Gap / Drift**), point counts, path lengths, **Follow**, **Fit Paths**, and **Clear** controls.
  - Automatically follows the moving Estimated Path during GPS loss and switches away from the demo preview path once real backend `position_update` messages arrive.
- **Day 5 — GPS outage simulation (`Simulate GPS Loss` toggle):**
  - Can be toggled before or mid-stream from the UI (`Simulate GPS Loss` / `Restore GPS Signal`).
  - Pauses the browser GPS watcher, freezes the blue Ground Truth path at the last known fix, and sends `gps_enabled: false` with `gps: null` while accelerometer, gyroscope, and orientation continue streaming uninterrupted.
  - Shows a live outage banner with **duration (s)** and **IMU-only frames sent**, a `GPS OUTAGE ACTIVE` map badge, and a timestamped **GPS Outage Log**.
- Shared payload contract: [docs/websocket-spec.md](../docs/websocket-spec.md).

## How to Demo GPS Loss (Step 3)

1. Tap **Start Sensor Stream** on your phone (or **Simulate Walk** on desktop).
2. Walk for 10–15 seconds so both the blue **Ground Truth** and red **Estimated Path** appear.
3. Tap **Simulate GPS Loss**:
   - The GPS pill switches to `sim loss`, the amber banner shows live outage duration & IMU-only frames sent, and the map marks the drop-out point.
   - The blue path freezes while IMU sensors keep streaming (`gps_enabled: false`, `gps: null`) and the red estimated path keeps moving.
4. Tap **Restore GPS Signal** to resume GPS updates and log the outage duration on the map & outage log.

## Local Setup

Requires **Node.js 18+ LTS**. If Node isn't installed yet on Windows:

```powershell
winget install OpenJS.NodeJS.LTS
```

Then install dependencies and start the dev server:

```powershell
cd frontend
copy .env.example .env
npm install
npm run dev
```

## Testing with Avi's FastAPI Backend (Local)

1. Start Avi's backend (`backend/main.py`) on port `8000`.
2. Start this frontend (`npm run dev`) on port `5173`.
3. Open `http://localhost:5173`, keep WebSocket URL as `ws://localhost:8000/ws/sensors`, and tap **Simulate Walk** — you should see `ACKs` incrementing, live `RTT`, and both paths animating on the map.

## Testing on Your Phone over HTTPS

Mobile browsers require HTTPS (`https://` and `wss://`) to enable motion, orientation, and GPS sensors.

### Option A: Cloudflare Tunnel (no account needed)

1. Tunnel the Vite frontend (port `5173`):
   ```powershell
   cloudflared tunnel --url http://localhost:5173
   ```
2. Tunnel Avi's FastAPI backend (port `8000`):
   ```powershell
   cloudflared tunnel --url http://localhost:8000
   ```
3. Open the `https://....trycloudflare.com` frontend URL on your phone.
4. Enter `wss://<backend-tunnel-domain>/ws/sensors` in the **WebSocket URL** field.
5. Tap **Start Sensor Stream** and allow Motion, Orientation, and Location permissions.

### Option B: ngrok

```powershell
ngrok http 5173
ngrok http 8000
```

Use the `https://` forwarding URL for the frontend on your phone and `wss://<backend-ngrok-domain>/ws/sensors` for the WebSocket URL.

> `vite.config.js` sets `server.allowedHosts: true` so tunnel hostnames work without Vite blocking the request.
