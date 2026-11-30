from __future__ import annotations

import time
from pathlib import Path
from typing import Any

from calibration.board_calibrator import ManualBoardCalibrator
from calibration.calibration_store import (
    calibration_exists,
    load_calibration,
    save_calibration,
)
from camera.camera_service import CameraConfig, CameraService
from config import AppConfig
from game.game_state import GameState
from scoring.dartboard_model import DartboardCalibration
from scoring.score_calculator import ScoreCalculator, ScoreResult
from vision.dart_detector import DartDetection, DartDetector
from vision.debug_draw import draw_board_overlay, draw_detection, save_debug_frames


def _cv2() -> Any:
    try:
        import cv2
    except ImportError as exc:
        raise RuntimeError(
            "OpenCV is required for the UI. Install dependencies with "
            "`pip install -r requirements.txt`."
        ) from exc
    return cv2


class DartsMvpApp:
    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self.window_name = "Darts MVP"
        self.calibration: DartboardCalibration | None = None
        self.calculator: ScoreCalculator | None = None
        self.detector = DartDetector()
        self.game_state = GameState()
        self.last_frame: Any | None = None
        self.last_detection: DartDetection | None = None
        self.last_score: ScoreResult | None = None

    def run(self) -> None:
        cv2 = _cv2()
        self._load_calibration_if_available()
        camera = CameraService(
            CameraConfig(
                index=self.config.camera_index,
                width=self.config.camera_width,
                height=self.config.camera_height,
                fps=self.config.camera_fps,
            )
        )

        with camera:
            cv2.namedWindow(self.window_name)
            cv2.setMouseCallback(self.window_name, self._on_mouse)
            while True:
                frame = camera.read()
                self.last_frame = frame.copy()
                preview = self._build_preview(frame)
                cv2.imshow(self.window_name, preview)

                key = cv2.waitKey(1) & 0xFF
                if key in {27, ord("q")}:
                    break
                self._handle_key(key, frame)

        cv2.destroyAllWindows()

    def _handle_key(self, key: int, frame: Any) -> None:
        if key == ord("c"):
            self._calibrate(frame)
        elif key == ord("r"):
            self.detector.set_reference_frame(frame)
            self.last_detection = None
            self.last_score = None
        elif key in {ord("d"), ord(" ")}:
            self._detect_and_score(frame)
        elif key == ord("x"):
            self.game_state.reset()
            self.last_detection = None
            self.last_score = None
        elif key == ord("s"):
            self._save_debug(frame)

    def _on_mouse(self, event: int, x: int, y: int, _flags: int, _param: object) -> None:
        cv2 = _cv2()
        if event != cv2.EVENT_LBUTTONDOWN or self.calculator is None:
            return
        self.last_detection = DartDetection((x, y), confidence=1.0, debug_info={"manual": True})
        self.last_score = self.calculator.calculate_score((x, y))
        self.game_state.correct_last_throw(self.last_score)

    def _load_calibration_if_available(self) -> None:
        if calibration_exists(self.config.calibration_file):
            self._set_calibration(load_calibration(self.config.calibration_file))

    def _set_calibration(self, calibration: DartboardCalibration) -> None:
        self.calibration = calibration
        self.calculator = ScoreCalculator(calibration)
        self.detector.calibration = calibration

    def _calibrate(self, frame: Any) -> None:
        calibrator = ManualBoardCalibrator()
        calibration = calibrator.calibrate(frame, camera_id=self.config.camera_index)
        save_calibration(calibration, self.config.calibration_file)
        self._set_calibration(calibration)

    def _detect_and_score(self, frame: Any) -> None:
        detection = self.detector.detect(frame)
        self.last_detection = detection
        if detection is None or self.calculator is None:
            self.last_score = None
            return
        self.last_score = self.calculator.calculate_score(detection.impact_point)
        self.game_state.add_throw(self.last_score)

    def _build_preview(self, frame: Any) -> Any:
        cv2 = _cv2()
        preview = frame.copy()
        if self.calibration is not None:
            preview = draw_board_overlay(preview, self.calibration)
        preview = draw_detection(preview, self.last_detection, self.last_score)
        self._draw_status(preview)
        return preview

    def _draw_status(self, frame: Any) -> None:
        cv2 = _cv2()
        lines = [
            "c calibrate | r reference | d/space detect | click correct | s save debug | x reset | q quit",
            f"total: {self.game_state.current_score.total}",
        ]
        if self.last_score is not None:
            lines.append(
                f"last: {self.last_score.score} {self.last_score.zone} "
                f"segment={self.last_score.segment}"
            )
        if self.calibration is None:
            lines.append("no calibration loaded")
        for index, line in enumerate(lines):
            cv2.putText(
                frame,
                line,
                (20, 30 + index * 28),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.65,
                (255, 255, 255),
                2,
                cv2.LINE_AA,
            )

    def _save_debug(self, frame: Any) -> None:
        if not self.config.debug_save_frames:
            return
        prefix = str(int(time.time()))
        overlay = self._build_preview(frame)
        save_debug_frames(
            Path(self.config.debug_output_dir),
            prefix,
            reference_frame=self.detector.reference_frame,
            current_frame=frame,
            motion=self.detector.last_motion,
            overlay=overlay,
        )
