from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from scoring.dartboard_model import DartboardCalibration
from vision.impact_detector import estimate_impact_point
from vision.motion_detector import MotionDetectionResult, MotionDetector, MotionDetectorConfig


@dataclass(frozen=True)
class DartDetection:
    impact_point: tuple[int, int]
    confidence: float
    contour_area: float | None = None
    debug_info: dict[str, Any] = field(default_factory=dict)


class DartDetector:
    def __init__(
        self,
        calibration: DartboardCalibration | None = None,
        motion_detector: MotionDetector | None = None,
    ) -> None:
        self.calibration = calibration
        self.motion_detector = motion_detector or MotionDetector(MotionDetectorConfig())
        self.reference_frame: Any | None = None
        self.last_motion: MotionDetectionResult | None = None

    def set_reference_frame(self, frame: Any) -> None:
        self.reference_frame = frame.copy()

    def detect(self, frame: Any) -> DartDetection | None:
        if self.reference_frame is None:
            raise RuntimeError("Reference frame must be set before detecting darts.")

        motion = self.motion_detector.detect(self.reference_frame, frame)
        self.last_motion = motion
        if not motion.contours:
            return None

        ranked = sorted(
            zip(motion.contours, motion.contour_areas, strict=True),
            key=lambda item: item[1],
            reverse=True,
        )
        contour, area = ranked[0]
        board_center = self.calibration.center if self.calibration is not None else None
        impact_point = estimate_impact_point(contour, board_center)
        confidence = min(1.0, area / 2000.0)
        return DartDetection(
            impact_point=impact_point,
            confidence=confidence,
            contour_area=area,
            debug_info={
                "contours": len(motion.contours),
                "areas": motion.contour_areas,
            },
        )
