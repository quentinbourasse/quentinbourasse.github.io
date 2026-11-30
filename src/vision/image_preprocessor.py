from __future__ import annotations

from typing import Any


def _cv2() -> Any:
    try:
        import cv2
    except ImportError as exc:
        raise RuntimeError(
            "OpenCV is required for image preprocessing. Install dependencies with "
            "`pip install -r requirements.txt`."
        ) from exc
    return cv2


def to_gray(frame: Any) -> Any:
    cv2 = _cv2()
    if len(frame.shape) == 2:
        return frame
    return cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)


def blur_gray(frame: Any, kernel_size: int) -> Any:
    cv2 = _cv2()
    gray = to_gray(frame)
    if kernel_size <= 1:
        return gray
    if kernel_size % 2 == 0:
        kernel_size += 1
    return cv2.GaussianBlur(gray, (kernel_size, kernel_size), 0)
