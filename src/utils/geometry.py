from __future__ import annotations

import math
from typing import TypeAlias

Point: TypeAlias = tuple[float, float]


def distance(a: Point, b: Point) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def normalize_angle_degrees(angle: float) -> float:
    return angle % 360.0


def clockwise_angle_degrees(origin: Point, reference_point: Point, point: Point) -> float:
    """Return clockwise angle from origin->reference_point to origin->point.

    Coordinates are image coordinates: x grows right, y grows down.
    """

    ref_x = reference_point[0] - origin[0]
    ref_y = reference_point[1] - origin[1]
    point_x = point[0] - origin[0]
    point_y = point[1] - origin[1]

    ref_len = math.hypot(ref_x, ref_y)
    point_len = math.hypot(point_x, point_y)
    if ref_len == 0:
        raise ValueError("Reference point must differ from origin.")
    if point_len == 0:
        return 0.0

    cross = ref_x * point_y - ref_y * point_x
    dot = ref_x * point_x + ref_y * point_y
    return normalize_angle_degrees(math.degrees(math.atan2(cross, dot)))
