from __future__ import annotations

import math
from typing import Any


def contour_centroid(contour: Any) -> tuple[int, int]:
    points = contour.reshape(-1, 2)
    x = sum(float(point[0]) for point in points) / len(points)
    y = sum(float(point[1]) for point in points) / len(points)
    return (int(round(x)), int(round(y)))


def estimate_impact_point(
    contour: Any,
    board_center: tuple[float, float] | None = None,
) -> tuple[int, int]:
    points = contour.reshape(-1, 2)
    if board_center is None:
        return contour_centroid(contour)

    best_point = min(
        points,
        key=lambda point: math.hypot(
            float(point[0]) - board_center[0],
            float(point[1]) - board_center[1],
        ),
    )
    return (int(best_point[0]), int(best_point[1]))
