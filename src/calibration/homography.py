from __future__ import annotations

from typing import Any


def _cv2() -> Any:
    try:
        import cv2
    except ImportError as exc:
        raise RuntimeError(
            "OpenCV is required for homography operations. Install dependencies with "
            "`pip install -r requirements.txt`."
        ) from exc
    return cv2


def compute_homography(source_points: Any, target_points: Any) -> Any:
    cv2 = _cv2()
    matrix, _mask = cv2.findHomography(source_points, target_points)
    return matrix


def warp_perspective(frame: Any, homography: Any, size: tuple[int, int]) -> Any:
    cv2 = _cv2()
    return cv2.warpPerspective(frame, homography, size)
