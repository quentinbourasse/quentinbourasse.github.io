from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path
from threading import RLock
from typing import Any

from calibration.board_calibrator import ManualCalibrationPoints, build_calibration_from_points
from calibration.calibration_store import (
    calibration_exists,
    load_calibration,
    save_calibration,
)
from config import AppConfig
from game.game_state import GameState, sanitize_player_names
from scoring.dartboard_model import DartboardCalibration
from scoring.score_calculator import ScoreCalculator, ScoreResult
from vision.dart_detector import DartDetection, DartDetector
from vision.debug_draw import draw_board_overlay, draw_detection, save_debug_frames


class WebStateError(RuntimeError):
    pass


@dataclass(frozen=True)
class CalibrationClickPayload:
    center: tuple[int, int]
    top_direction_point: tuple[int, int]
    double_outer_point: tuple[int, int]


@dataclass(frozen=True)
class NewGamePayload:
    mode: str
    player_names: list[str]


def point_from_payload(payload: dict[str, Any], key: str = "point") -> tuple[int, int]:
    raw_point = payload.get(key)
    if not isinstance(raw_point, list | tuple) or len(raw_point) != 2:
        raise WebStateError(f"Missing or invalid `{key}` point.")
    return (int(round(float(raw_point[0]))), int(round(float(raw_point[1]))))


def calibration_payload_from_json(payload: dict[str, Any]) -> CalibrationClickPayload:
    return CalibrationClickPayload(
        center=point_from_payload(payload, "center"),
        top_direction_point=point_from_payload(payload, "top_direction_point"),
        double_outer_point=point_from_payload(payload, "double_outer_point"),
    )


def new_game_payload_from_json(payload: dict[str, Any]) -> NewGamePayload:
    mode = str(payload.get("mode", "301"))
    raw_players = payload.get("players", ["Player 1"])
    if not isinstance(raw_players, list | tuple):
        raise WebStateError("`players` must be a list of player names.")
    player_names = sanitize_player_names([str(name) for name in raw_players])
    return NewGamePayload(mode=mode, player_names=player_names)


def score_to_dict(score: ScoreResult | None) -> dict[str, Any] | None:
    if score is None:
        return None
    return {
        "score": score.score,
        "segment": score.segment,
        "multiplier": score.multiplier,
        "zone": score.zone,
        "radius_ratio": score.radius_ratio,
        "angle_degrees": score.angle_degrees,
    }


def detection_to_dict(detection: DartDetection | None) -> dict[str, Any] | None:
    if detection is None:
        return None
    return {
        "impact_point": [detection.impact_point[0], detection.impact_point[1]],
        "confidence": detection.confidence,
        "contour_area": detection.contour_area,
        "debug_info": detection.debug_info,
    }


class WebDartsState:
    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self.lock = RLock()
        self.calibration: DartboardCalibration | None = None
        self.calculator: ScoreCalculator | None = None
        self.detector = DartDetector()
        self.game_state = GameState()
        self.latest_frame: Any | None = None
        self.latest_frame_shape: tuple[int, ...] | None = None
        self.last_detection: DartDetection | None = None
        self.last_score: ScoreResult | None = None
        self.last_debug_prefix: str | None = None

    def load_calibration_if_available(self) -> None:
        with self.lock:
            if calibration_exists(self.config.calibration_file):
                self._set_calibration(load_calibration(self.config.calibration_file))

    def set_latest_frame(self, frame: Any) -> None:
        with self.lock:
            self.latest_frame = frame.copy()
            self.latest_frame_shape = tuple(int(value) for value in frame.shape)

    def new_game(self, payload: NewGamePayload) -> dict[str, Any]:
        with self.lock:
            self.game_state = GameState.new_game(payload.mode, payload.player_names)
            self.last_detection = None
            self.last_score = None
            return self.status()

    def set_calibration_from_payload(self, payload: CalibrationClickPayload) -> dict[str, Any]:
        with self.lock:
            if self.latest_frame_shape is None:
                raise WebStateError("No camera frame available for calibration.")
            points = ManualCalibrationPoints(
                center=payload.center,
                top_direction_point=payload.top_direction_point,
                double_outer_point=payload.double_outer_point,
            )
            calibration = build_calibration_from_points(
                self.latest_frame_shape,
                points,
                camera_id=self.config.camera_index,
            )
            save_calibration(calibration, self.config.calibration_file)
            self._set_calibration(calibration)
            return self.status()

    def set_reference_frame(self) -> dict[str, Any]:
        with self.lock:
            if self.latest_frame is None:
                raise WebStateError("No camera frame available for reference capture.")
            self.detector.set_reference_frame(self.latest_frame)
            self.last_detection = None
            self.last_score = None
            return self.status()

    def detect_latest(self) -> dict[str, Any]:
        with self.lock:
            if self.latest_frame is None:
                raise WebStateError("No camera frame available for detection.")
            if self.detector.reference_frame is None:
                raise WebStateError("Capture a reference frame before detection.")

            detection = self.detector.detect(self.latest_frame)
            self.last_detection = detection
            if detection is None:
                self.last_score = None
                return self.status()
            if self.calculator is None:
                self.last_score = None
                return self.status()

            self.last_score = self.calculator.calculate_score(detection.impact_point)
            self.game_state.add_throw(self.last_score)
            return self.status()

    def manual_score(self, point: tuple[int, int]) -> dict[str, Any]:
        with self.lock:
            if self.calculator is None:
                raise WebStateError("Calibrate the board before manual scoring.")
            self.last_detection = DartDetection(
                impact_point=point,
                confidence=1.0,
                debug_info={"manual": True},
            )
            self.last_score = self.calculator.calculate_score(point)
            self.game_state.correct_last_throw(self.last_score)
            return self.status()

    def save_debug(self) -> dict[str, Any]:
        with self.lock:
            if self.latest_frame is None:
                raise WebStateError("No camera frame available for debug saving.")
            if not self.config.debug_save_frames:
                raise WebStateError("Debug frame saving is disabled.")
            prefix = str(int(time.time()))
            overlay = self.draw_overlay(self.latest_frame)
            save_debug_frames(
                Path(self.config.debug_output_dir),
                prefix,
                reference_frame=self.detector.reference_frame,
                current_frame=self.latest_frame,
                motion=self.detector.last_motion,
                overlay=overlay,
            )
            self.last_debug_prefix = prefix
            return self.status()

    def reset(self) -> dict[str, Any]:
        with self.lock:
            self.game_state.reset()
            self.last_detection = None
            self.last_score = None
            return self.status()

    def draw_overlay(self, frame: Any) -> Any:
        with self.lock:
            preview = frame.copy()
            if self.calibration is not None:
                preview = draw_board_overlay(preview, self.calibration)
            return draw_detection(preview, self.last_detection, self.last_score)

    def status(self) -> dict[str, Any]:
        game = self.game_state.to_dict()
        current_player = game["players"][game["current_player_index"]]
        return {
            "calibrated": self.calibration is not None,
            "calibration": self.calibration.to_dict() if self.calibration is not None else None,
            "reference_ready": self.detector.reference_frame is not None,
            "last_detection": detection_to_dict(self.last_detection),
            "last_score": score_to_dict(self.last_score),
            "total": current_player.get("remaining", current_player["free_total"]),
            "throws": current_player["throws"],
            "game": game,
            "debug_output_dir": self.config.debug_output_dir,
            "last_debug_prefix": self.last_debug_prefix,
        }

    def _set_calibration(self, calibration: DartboardCalibration) -> None:
        self.calibration = calibration
        self.calculator = ScoreCalculator(calibration)
        self.detector.calibration = calibration
