# gps-independent-positioning

A GPS-independent positioning project split across a sensor-enabled frontend, a Python backend, and shared API/WebSocket specifications.

## Repository Structure

```text
gps-independent-positioning/
├── frontend/          # Ashu (React + Vite + Sensors)
├── backend/           # Avi (Python + FastAPI)
├── docs/              # Shared API/WebSocket payload specs
├── .gitignore
└── README.md
```

## Ownership

| Directory | Owner | Stack | Purpose |
| --- | --- | --- | --- |
| `frontend/` | Ashu | React + Vite + Sensors | Client app for sensor capture and positioning UI |
| `backend/` | Avi | Python + FastAPI | Positioning API and WebSocket server |
| `docs/` | Shared | Markdown / JSON | Shared REST API and WebSocket payload specs |

## Next Steps

- Initialize the React + Vite app inside `frontend/`
- Initialize the Python + FastAPI service inside `backend/`
- Define REST and WebSocket payload contracts inside `docs/`
