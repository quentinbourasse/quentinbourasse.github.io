from __future__ import annotations

from dataclasses import dataclass

from scoring.dartboard_model import DartboardCalibration, ScoreZone


@dataclass(frozen=True)
class ScoreResult:
    score: int
    segment: int | None
    multiplier: int
    zone: str
    radius_ratio: float
    angle_degrees: float


class ScoreCalculator:
    def __init__(self, calibration: DartboardCalibration) -> None:
        self.calibration = calibration

    def calculate_score(self, point: tuple[float, float]) -> ScoreResult:
        polar = self.calibration.point_to_polar(point)
        return self.calculate_from_polar(polar.radius_ratio, polar.angle_degrees)

    def calculate_from_polar(
        self,
        radius_ratio: float,
        angle_degrees: float,
    ) -> ScoreResult:
        radii = self.calibration.radii
        segment = self.calibration.segment_from_angle(angle_degrees)

        if radius_ratio > radii.double_outer_radius_ratio:
            return ScoreResult(0, None, 0, ScoreZone.MISS, radius_ratio, angle_degrees)
        if radius_ratio <= radii.bullseye_radius_ratio:
            return ScoreResult(50, None, 0, ScoreZone.BULLSEYE, radius_ratio, angle_degrees)
        if radius_ratio <= radii.bull_radius_ratio:
            return ScoreResult(25, None, 0, ScoreZone.BULL, radius_ratio, angle_degrees)
        if radii.triple_inner_radius_ratio <= radius_ratio <= radii.triple_outer_radius_ratio:
            return ScoreResult(segment * 3, segment, 3, ScoreZone.TRIPLE, radius_ratio, angle_degrees)
        if radii.double_inner_radius_ratio <= radius_ratio <= radii.double_outer_radius_ratio:
            return ScoreResult(segment * 2, segment, 2, ScoreZone.DOUBLE, radius_ratio, angle_degrees)
        return ScoreResult(segment, segment, 1, ScoreZone.SINGLE, radius_ratio, angle_degrees)
