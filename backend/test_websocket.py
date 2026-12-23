import asyncio
import websockets
import json
import time


async def test_connection():

    uri = "ws://127.0.0.1:8000/ws/sensors"

    async with websockets.connect(uri) as websocket:

        sensor_data = {
            "type": "sensor_frame",
            "timestamp": int(time.time() * 1000),
            "gps_enabled": True,
            "accelerometer": {
                "x": 0.12,
                "y": 9.75,
                "z": 0.34
            }
        }

        await websocket.send(json.dumps(sensor_data))

        response = await websocket.recv()

        print("Server response:", response)


asyncio.run(test_connection())