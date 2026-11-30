from __future__ import annotations

from dataclasses import dataclass
from typing import Any


def _cv2() -> Any:
    try:
        import cv2
    except ImportError as exc:
        raise RuntimeError(
            "OpenCV is required for camera capture. Install dependencies with "
            "`pip install -r requirements.txt`."
        ) from exc
    return cv2


@dataclass(frozen=True)
class CameraConfig:
    index: int = 0
    width: int = 1280
    height: int = 720
    fps: int = 30


class CameraService:
    def __init__(self, config: CameraConfig) -> None:
        self.config = config
        self._capture: Any | None = None

    @staticmethod
    def list_available(max_index: int = 5) -> list[int]:
        cv2 = _cv2()
        available: list[int] = []
        for index in range(max_index + 1):
            capture = cv2.VideoCapture(index)
            try:
                if capture.isOpened():
                    ok, _ = capture.read()
                    if ok:
                        available.append(index)
            finally:
                capture.release()
        return available

    def open(self) -> None:
        cv2 = _cv2()
        capture = cv2.VideoCapture(self.config.index)
        if not capture.isOpened():
            raise RuntimeError(f"Unable to open camera index {self.config.index}.")

        capture.set(cv2.CAP_PROP_FRAME_WIDTH, self.config.width)
        capture.set(cv2.CAP_PROP_FRAME_HEIGHT, self.config.height)
        capture.set(cv2.CAP_PROP_FPS, self.config.fps)
        self._capture = capture

    @property
    def is_opened(self) -> bool:
        return self._capture is not None and self._capture.isOpened()

    def read(self) -> Any:
        if self._capture is None:
            raise RuntimeError("Camera is not opened.")

        ok, frame = self._capture.read()
        if not ok or frame is None:
            raise RuntimeError("Unable to read frame from camera.")
        return frame

    def release(self) -> None:
        if self._capture is not None:
            self._capture.release()
            self._capture = None

    def __enter__(self) -> "CameraService":
        self.open()
        return self

    def __exit__(self, *_exc: object) -> None:
        self.release()
