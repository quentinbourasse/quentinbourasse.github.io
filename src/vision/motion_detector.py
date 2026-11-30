from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from vision.image_preprocessor import blur_gray


def _cv2() -> Any:
    try:
        import cv2
    except ImportError as exc:
        raise RuntimeError(
            "OpenCV is required for motion detection. Install dependencies with "
            "`pip install -r requirements.txt`."
        ) from exc
    return cv2


@dataclass(frozen=True)
class MotionDetectorConfig:
    threshold: int = 35
    min_area: float = 80.0
    blur_kernel_size: int = 5
    morph_kernel_size: int = 3
    dilate_iterations: int = 2


@dataclass
class MotionDetectionResult:
    mask: Any
    contours: list[Any] = field(default_factory=list)
    contour_areas: list[float] = field(default_factory=list)

    @property
    def has_motion(self) -> bool:
        return bool(self.contours)


class MotionDetector:
    def __init__(self, config: MotionDetectorConfig | None = None) -> None:
        self.config = config or MotionDetectorConfig()

    def detect(self, reference_frame: Any, current_frame: Any) -> MotionDetectionResult:
        cv2 = _cv2()
        reference = blur_gray(reference_frame, self.config.blur_kernel_size)
        current = blur_gray(current_frame, self.config.blur_kernel_size)

        diff = cv2.absdiff(reference, current)
        _threshold, mask = cv2.threshold(diff, self.config.threshold, 255, cv2.THRESH_BINARY)

        if self.config.morph_kernel_size > 1:
            kernel = cv2.getStructuringElement(
                cv2.MORPH_ELLIPSE,
                (self.config.morph_kernel_size, self.config.morph_kernel_size),
            )
            mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
            mask = cv2.dilate(mask, kernel, iterations=self.config.dilate_iterations)

        contours, _hierarchy = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        significant: list[Any] = []
        areas: list[float] = []
        for contour in contours:
            area = float(cv2.contourArea(contour))
            if area >= self.config.min_area:
                significant.append(contour)
                areas.append(area)

        return MotionDetectionResult(mask=mask, contours=significant, contour_areas=areas)
