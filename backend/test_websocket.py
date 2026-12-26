
import asyncio
import websockets
import json
import time


async def test_connection():
    uri = "ws://127.0.0.1:8000/ws/sensors"

    async with websockets.connect(uri) as websocket:

        # Simulated sensor data
        sensor_data = {
            "type": "sensor_frame",
            "timestamp": 0,
            "gps_enabled": True,
            "accelerometer": {
                "x": 0.12,
                "y": 9.75,
                "z": 0.34
            },
            "linear_acceleration": {
                 "x": 0.10,
                 "y": 0.20,
                "z": 0.05
            }
            
            
        }

        # Send 3 sensor readings
        for i in range(3):

            sensor_data["timestamp"] = 1000 + (i * 20)

            await websocket.send(json.dumps(sensor_data))

            response = await websocket.recv()

            print(f"Reading {i + 1}:")
            print("Server response:", response)
            print("-" * 40)

            # Small delay between readings
            await asyncio.sleep(0.02)


asyncio.run(test_connection())
