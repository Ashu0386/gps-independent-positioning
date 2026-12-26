
from typing import Literal
from pydantic import BaseModel


class Accelerometer(BaseModel):
    x: float | None = None
    y: float | None = None
    z: float | None = None


class Gyroscope(BaseModel):
    alpha: float | None = None
    beta: float | None = None
    gamma: float | None = None


class Orientation(BaseModel):
    alpha: float | None = None
    beta: float | None = None
    gamma: float | None = None
    compass_heading: float | None = None


class GPS(BaseModel):
    lat: float | None = None
    lng: float | None = None
    accuracy: float | None = None
    speed: float | None = None
    heading: float | None = None
    altitude: float | None = None


class SensorFrame(BaseModel):
    type: Literal["sensor_frame"]
    timestamp: int
    gps_enabled: bool

    accelerometer: Accelerometer | None = None
    linear_acceleration: Accelerometer | None = None
    gyroscope: Gyroscope | None = None
    orientation: Orientation | None = None
    gps: GPS | None = None
