from fastapi import FastAPI,WebSocket,WebSocketDisconnect
from pydantic import ValidationError
from schemas import SensorFrame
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

           try:
              frame = SensorFrame.model_validate(data)

              await websocket.send_json({
                 "type": "ack",
                 "received": True,
                 "timestamp": frame.timestamp
               })

           except ValidationError as e:
                await websocket.send_json({
                  "type": "error",
                  "message": "Invalid sensor data",
                  "details": e.errors()
                })
    except WebSocketDisconnect:
        print("Frontend disconnected")
