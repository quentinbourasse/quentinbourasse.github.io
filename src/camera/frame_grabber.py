from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from camera.camera_service import CameraService


@dataclass
class FrameSnapshot:
    frame: Any
    frame_index: int


class FrameGrabber:
    """Small synchronous frame grabber for the MVP loop."""

    def __init__(self, camera: CameraService) -> None:
        self.camera = camera
        self.frame_index = 0
        self.latest: FrameSnapshot | None = None

    def grab(self) -> FrameSnapshot:
        frame = self.camera.read()
        self.frame_index += 1
        self.latest = FrameSnapshot(frame=frame, frame_index=self.frame_index)
        return self.latest
