from __future__ import annotations

import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from scoring.dartboard_model import DartboardCalibration, ScoreZone
from scoring.score_calculator import ScoreCalculator


def point_at(center: tuple[float, float], radius_px: float, radius_ratio: float, angle_degrees: float) -> tuple[float, float]:
    angle = math.radians(angle_degrees)
    return (
        center[0] + radius_px * radius_ratio * math.sin(angle),
        center[1] - radius_px * radius_ratio * math.cos(angle),
    )


class ScoreCalculatorTest(unittest.TestCase):
    def setUp(self) -> None:
        self.calibration = DartboardCalibration(
            image_width=200,
            image_height=200,
            center=(100, 100),
            top_direction_point=(100, 0),
            double_outer_radius_px=100,
        )
        self.calculator = ScoreCalculator(self.calibration)

    def score_at(self, radius_ratio: float, angle_degrees: float):
        return self.calculator.calculate_score(
            point_at(self.calibration.center, self.calibration.double_outer_radius_px, radius_ratio, angle_degrees)
        )

    def test_bullseye(self) -> None:
        result = self.calculator.calculate_score((100, 100))
        self.assertEqual(result.score, 50)
        self.assertEqual(result.zone, ScoreZone.BULLSEYE)
        self.assertIsNone(result.segment)

    def test_bull(self) -> None:
        result = self.score_at(0.06, 90)
        self.assertEqual(result.score, 25)
        self.assertEqual(result.zone, ScoreZone.BULL)

    def test_triple_20(self) -> None:
        result = self.score_at(0.56, 0)
        self.assertEqual(result.score, 60)
        self.assertEqual(result.segment, 20)
        self.assertEqual(result.multiplier, 3)
        self.assertEqual(result.zone, ScoreZone.TRIPLE)

    def test_double_20(self) -> None:
        result = self.score_at(0.95, 0)
        self.assertEqual(result.score, 40)
        self.assertEqual(result.segment, 20)
        self.assertEqual(result.multiplier, 2)
        self.assertEqual(result.zone, ScoreZone.DOUBLE)

    def test_single_1(self) -> None:
        result = self.score_at(0.4, 18)
        self.assertEqual(result.score, 1)
        self.assertEqual(result.segment, 1)
        self.assertEqual(result.multiplier, 1)
        self.assertEqual(result.zone, ScoreZone.SINGLE)

    def test_miss(self) -> None:
        result = self.score_at(1.05, 0)
        self.assertEqual(result.score, 0)
        self.assertIsNone(result.segment)
        self.assertEqual(result.zone, ScoreZone.MISS)


if __name__ == "__main__":
    unittest.main()
