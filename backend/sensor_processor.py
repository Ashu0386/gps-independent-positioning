
import math


def process_sensor_data(sensor_frame, previous_timestamp=None):

    processed_data = sensor_frame.model_dump()

    # 1. Get current timestamp
    current_timestamp = processed_data["timestamp"]

    # 2. Calculate time difference
    if previous_timestamp is None:
        dt = None
    else:
        dt = (current_timestamp - previous_timestamp) / 1000

    processed_data["dt"] = dt

    # 3. Validate timestamp
    processed_data["timestamp_valid"] = (
        isinstance(current_timestamp, int)
        and current_timestamp > 0
    )

    # 4. Check raw accelerometer availability
    accelerometer = processed_data["accelerometer"]

    processed_data["accelerometer_available"] = (
        accelerometer is not None
        and all(
            accelerometer[axis] is not None
            for axis in ["x", "y", "z"]
        )
    )

    # 5. Validate raw accelerometer values
    processed_data["accelerometer_valid"] = (
        processed_data["accelerometer_available"]
        and all(
            math.isfinite(accelerometer[axis])
            for axis in ["x", "y", "z"]
        )
    )

    # 6. Check linear acceleration availability
    linear_acceleration = processed_data["linear_acceleration"]

    processed_data["linear_acceleration_available"] = (
        linear_acceleration is not None
        and all(
            linear_acceleration[axis] is not None
            for axis in ["x", "y", "z"]
        )
    )

    # 7. Validate linear acceleration values
    processed_data["linear_acceleration_valid"] = (
        processed_data["linear_acceleration_available"]
        and all(
            math.isfinite(linear_acceleration[axis])
            for axis in ["x", "y", "z"]
        )
    )

    # 8. Check GPS availability
    gps = processed_data["gps"]

    processed_data["gps_available"] = (
        gps is not None
        and gps["lat"] is not None
        and gps["lng"] is not None
    )

    # 9. Detect GPS unavailability
    processed_data["gps_unavailable"] = (
        not processed_data["gps_available"]
    )

    return processed_data, current_timestamp
