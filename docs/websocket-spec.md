# WebSocket Payload Spec (v1 — Day 1)

Shared contract between `frontend/` (Ashu) and `backend/` (Avi).

## Endpoint

- **Local development:** `ws://localhost:8000/ws/sensors`
- **Phone testing over HTTPS tunnel:** `wss://<backend-tunnel-domain>/ws/sensors`

> **Note:** Smartphone browsers require HTTPS (`https://` / `wss://`) to grant motion, orientation, and GPS permissions.

## Stream Rate

- Frontend sends `sensor_frame` messages at a fixed interval (default **10 Hz / 100 ms**, configurable to 5, 10, or 20 Hz in the UI).

## Client → Server: `sensor_frame`

```json
{
  "type": "sensor_frame",
  "timestamp": 1734888000000,
  "gps_enabled": true,
  "accelerometer": {
    "x": 0.12,
    "y": 9.75,
    "z": 0.34
  },
  "linear_acceleration": {
    "x": 0.05,
    "y": 0.10,
    "z": -0.02
  },
  "gyroscope": {
    "alpha": 1.2,
    "beta": -0.4,
    "gamma": 0.1
  },
  "orientation": {
    "alpha": 182.5,
    "beta": 12.1,
    "gamma": -1.3,
    "compass_heading": 182.5
  },
  "gps": {
    "lat": 28.6139,
    "lng": 77.2090,
    "accuracy": 4.5,
    "speed": 1.2,
    "heading": 180.0,
    "altitude": 216.0
  }
}
```

### Field Reference

| Field | Type | Units | Notes |
| --- | --- | --- | --- |
| `type` | `string` | — | Always `"sensor_frame"` |
| `timestamp` | `number` | ms | Unix epoch milliseconds (`Date.now()`) |
| `gps_enabled` | `boolean` | — | `true` normally; `false` when GPS outage simulation is active (Step 3 / Day 5) |
| `accelerometer` | `object \| null` | `m/s²` | `DeviceMotionEvent.accelerationIncludingGravity` (`x`, `y`, `z`) |
| `linear_acceleration` | `object \| null` | `m/s²` | `DeviceMotionEvent.acceleration` without gravity (`x`, `y`, `z`) |
| `gyroscope` | `object \| null` | `deg/s` | `DeviceMotionEvent.rotationRate` (`alpha`, `beta`, `gamma`) |
| `orientation` | `object \| null` | `deg` | `DeviceOrientationEvent` (`alpha`, `beta`, `gamma`, optional `compass_heading` 0–360°) |
| `gps` | `object \| null` | mixed | `lat`/`lng` (WGS84 deg), `accuracy`/`altitude` (m), `speed` (m/s), `heading` (deg). `null` if no fix yet or `gps_enabled` is `false` |

Individual sensor objects or fields may be `null` depending on device hardware, browser permissions, or pending GPS fix.

### GPS Outage Frame Example (Day 5 — Simulate GPS Loss)

When the user taps **Simulate GPS Loss**, the frontend stops updating/sending GPS coordinates while continuing to stream accelerometer, linear acceleration, gyroscope, and orientation frames:

```json
{
  "type": "sensor_frame",
  "timestamp": 1734888015000,
  "gps_enabled": false,
  "accelerometer": { "x": 0.28, "y": 10.65, "z": 0.41 },
  "linear_acceleration": { "x": 0.28, "y": 0.84, "z": 0.41 },
  "gyroscope": { "alpha": 9.4, "beta": -1.8, "gamma": 0.7 },
  "orientation": { "alpha": 175.2, "beta": 14.3, "gamma": -0.9, "compass_heading": 184.8 },
  "gps": null
}
```

## Server → Client: `ack` (Live in Backend PR #2)

Implemented in `backend/main.py` (`Avanindera/backend` PR #2). Returned for every `sensor_frame` received so the frontend can track delivery and round-trip latency (RTT):

```json
{
  "type": "ack",
  "received": true,
  "timestamp": 1734888000000
}
```

## Server → Client: `position_update` (Step 2 / Day 3–4)

Once dead-reckoning math is added in `backend/`, return `position_update` messages to plot the red **Estimated Path** alongside the blue **Ground Truth** GPS path on the Leaflet dashboard:

```json
{
  "type": "position_update",
  "timestamp": 1734888000100,
  "estimated_position": {
    "lat": 28.61392,
    "lng": 77.20901
  },
  "heading": 182.5,
  "speed": 1.15,
  "step_count": 42,
  "drift_error_m": 2.4
}
```

The frontend accepts `position_update` messages alongside `ack` messages on the same `/ws/sensors` connection. If `drift_error_m` is omitted, the frontend computes the live Haversine distance between the latest GPS fix and estimated position.
