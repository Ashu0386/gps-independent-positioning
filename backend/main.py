from fastapi import FastAPI,WebSocket,WebSocketDisconnect

app = FastAPI(
    title="GPS-Independent Positioning System",
    description="Backend for smartphone-based movement and position estimation",
    version="1.0.0"
)


@app.get("/")
def home():
    return {
        "message": "GPS-Independent Positioning Backend is running!"
    }

@app.websocket("/ws/sensors")
async def sensor_stream(websocket: WebSocket):

    await websocket.accept()

    try:
        while True:
            data = await websocket.receive_json()

            if data.get("type") == "sensor_frame":

                await websocket.send_json({
                    "type": "ack",
                    "received": True,
                    "timestamp": data.get("timestamp")
                })

    except WebSocketDisconnect:
        print("Frontend disconnected")
