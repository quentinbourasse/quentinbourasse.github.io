from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any

from scoring.dartboard_model import DartboardCalibration


def _cv2() -> Any:
    try:
        import cv2
    except ImportError as exc:
        raise RuntimeError(
            "OpenCV is required for manual calibration. Install dependencies with "
            "`pip install -r requirements.txt`."
        ) from exc
    return cv2


@dataclass
class ManualCalibrationPoints:
    center: tuple[int, int] | None = None
    top_direction_point: tuple[int, int] | None = None
    double_outer_point: tuple[int, int] | None = None
    clicks: list[tuple[int, int]] = field(default_factory=list)

    def add_click(self, x: int, y: int) -> None:
        point = (x, y)
        self.clicks.append(point)
        if self.center is None:
            self.center = point
        elif self.top_direction_point is None:
            self.top_direction_point = point
        elif self.double_outer_point is None:
            self.double_outer_point = point

    @property
    def is_complete(self) -> bool:
        return (
            self.center is not None
            and self.top_direction_point is not None
            and self.double_outer_point is not None
        )


def build_calibration_from_points(
    image_shape: tuple[int, int] | tuple[int, int, int],
    points: ManualCalibrationPoints,
    camera_id: int = 0,
) -> DartboardCalibration:
    if not points.is_complete:
        raise ValueError("Manual calibration requires center, top point, and outer double point.")

    height = int(image_shape[0])
    width = int(image_shape[1])
    assert points.center is not None
    assert points.top_direction_point is not None
    assert points.double_outer_point is not None

    radius = math.dist(points.center, points.double_outer_point)
    return DartboardCalibration(
        camera_id=camera_id,
        image_width=width,
        image_height=height,
        center=points.center,
        top_direction_point=points.top_direction_point,
        double_outer_radius_px=radius,
    )


class ManualBoardCalibrator:
    """OpenCV click-based calibration for the MVP.

    Click order:
    1. board center
    2. top of segment 20 direction
    3. outer edge of the double ring
    """

    def __init__(self, window_name: str = "Darts calibration") -> None:
        self.window_name = window_name
        self.points = ManualCalibrationPoints()

    def calibrate(self, frame: Any, camera_id: int = 0) -> DartboardCalibration:
        cv2 = _cv2()
        self.points = ManualCalibrationPoints()

        def on_mouse(event: int, x: int, y: int, _flags: int, _param: object) -> None:
            if event == cv2.EVENT_LBUTTONDOWN and not self.points.is_complete:
                self.points.add_click(x, y)

        cv2.namedWindow(self.window_name)
        cv2.setMouseCallback(self.window_name, on_mouse)

        while True:
            preview = frame.copy()
            self._draw_preview(preview)
            cv2.imshow(self.window_name, preview)
            key = cv2.waitKey(20) & 0xFF
            if key in {27, ord("q")}:
                cv2.destroyWindow(self.window_name)
                raise RuntimeError("Calibration cancelled.")
            if self.points.is_complete and key in {13, ord("s"), ord(" ")}:
                cv2.destroyWindow(self.window_name)
                return build_calibration_from_points(frame.shape, self.points, camera_id)

    def _draw_preview(self, frame: Any) -> None:
        cv2 = _cv2()
        labels = ["center", "top 20", "outer double"]
        for index, point in enumerate(self.points.clicks):
            cv2.circle(frame, point, 5, (0, 255, 0), -1)
            cv2.putText(
                frame,
                labels[index],
                (point[0] + 8, point[1] - 8),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.5,
                (0, 255, 0),
                1,
                cv2.LINE_AA,
            )

        if self.points.center and self.points.double_outer_point:
            radius = int(math.dist(self.points.center, self.points.double_outer_point))
            cv2.circle(frame, self.points.center, radius, (255, 0, 0), 2)

        next_label = labels[min(len(self.points.clicks), len(labels) - 1)]
        cv2.putText(
            frame,
            f"Click {next_label}. Press Space/Enter to save, q to cancel.",
            (20, 30),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.7,
            (255, 255, 255),
            2,
            cv2.LINE_AA,
        )
