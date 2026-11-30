from __future__ import annotations

from pathlib import Path
from typing import Any

from scoring.dartboard_model import DartboardCalibration, DartboardRadii
from scoring.score_calculator import ScoreResult
from utils.file_utils import ensure_dir
from vision.dart_detector import DartDetection
from vision.motion_detector import MotionDetectionResult


def _cv2() -> Any:
    try:
        import cv2
    except ImportError as exc:
        raise RuntimeError(
            "OpenCV is required for debug drawing. Install dependencies with "
            "`pip install -r requirements.txt`."
        ) from exc
    return cv2


def draw_board_overlay(frame: Any, calibration: DartboardCalibration) -> Any:
    cv2 = _cv2()
    overlay = frame.copy()
    center = (int(round(calibration.center[0])), int(round(calibration.center[1])))
    radii = calibration.radii
    for ratio, color in _ring_styles(radii):
        radius = int(round(calibration.double_outer_radius_px * ratio))
        cv2.circle(overlay, center, radius, color, 1)
    cv2.line(
        overlay,
        center,
        (
            int(round(calibration.top_direction_point[0])),
            int(round(calibration.top_direction_point[1])),
        ),
        (255, 255, 0),
        1,
    )
    return overlay


def draw_detection(
    frame: Any,
    detection: DartDetection | None,
    score: ScoreResult | None = None,
) -> Any:
    cv2 = _cv2()
    overlay = frame.copy()
    if detection is None:
        return overlay

    cv2.circle(overlay, detection.impact_point, 7, (0, 0, 255), -1)
    label = "impact"
    if score is not None:
        label = f"{score.score} {score.zone}"
    cv2.putText(
        overlay,
        label,
        (detection.impact_point[0] + 10, detection.impact_point[1] - 10),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.6,
        (0, 0, 255),
        2,
        cv2.LINE_AA,
    )
    return overlay


def draw_motion_contours(frame: Any, motion: MotionDetectionResult | None) -> Any:
    cv2 = _cv2()
    overlay = frame.copy()
    if motion is None:
        return overlay
    cv2.drawContours(overlay, motion.contours, -1, (0, 255, 255), 2)
    return overlay


def save_debug_frames(
    output_dir: str | Path,
    prefix: str,
    reference_frame: Any | None = None,
    current_frame: Any | None = None,
    motion: MotionDetectionResult | None = None,
    overlay: Any | None = None,
) -> None:
    cv2 = _cv2()
    target_dir = ensure_dir(output_dir)
    if reference_frame is not None:
        cv2.imwrite(str(target_dir / f"{prefix}_reference.png"), reference_frame)
    if current_frame is not None:
        cv2.imwrite(str(target_dir / f"{prefix}_current.png"), current_frame)
    if motion is not None:
        cv2.imwrite(str(target_dir / f"{prefix}_mask.png"), motion.mask)
    if overlay is not None:
        cv2.imwrite(str(target_dir / f"{prefix}_overlay.png"), overlay)


def _ring_styles(radii: DartboardRadii) -> list[tuple[float, tuple[int, int, int]]]:
    return [
        (radii.bullseye_radius_ratio, (0, 0, 255)),
        (radii.bull_radius_ratio, (0, 255, 0)),
        (radii.triple_inner_radius_ratio, (255, 0, 255)),
        (radii.triple_outer_radius_ratio, (255, 0, 255)),
        (radii.double_inner_radius_ratio, (255, 0, 0)),
        (radii.double_outer_radius_ratio, (255, 0, 0)),
    ]
