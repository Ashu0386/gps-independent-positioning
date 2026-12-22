# Frontend

- **Owner:** Ashu
- **Stack:** React + Vite + Browser Sensors + WebSockets

## Day 1 Features

- `src/hooks/useSensorStream.js` — reads accelerometer, linear acceleration, gyroscope, orientation/compass, and high-accuracy GPS, handles iOS 13+ sensor permission prompts, and streams `sensor_frame` JSON payloads over WebSocket at a configurable rate (5 / 10 / 20 Hz) with bounded reconnects.
- `src/App.jsx` — mobile-first sensor test console with HTTPS warning, editable WebSocket URL (saved in `localStorage`), live sensor readouts, status pills, packet counter, and backend response preview.
- Shared payload contract: [docs/websocket-spec.md](../docs/websocket-spec.md).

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
