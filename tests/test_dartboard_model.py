from __future__ import annotations

import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from scoring.dartboard_model import (
    SEGMENTS_CLOCKWISE_FROM_20,
    DartboardCalibration,
    DartboardRadii,
)


class DartboardModelTest(unittest.TestCase):
    def setUp(self) -> None:
        self.calibration = DartboardCalibration(
            image_width=200,
            image_height=200,
            center=(100, 100),
            top_direction_point=(100, 0),
            double_outer_radius_px=100,
        )

    def test_segment_order_starts_at_20(self) -> None:
        self.assertEqual(SEGMENTS_CLOCKWISE_FROM_20[0], 20)
        self.assertEqual(SEGMENTS_CLOCKWISE_FROM_20[1], 1)
        self.assertEqual(len(SEGMENTS_CLOCKWISE_FROM_20), 20)

    def test_point_to_polar(self) -> None:
        polar = self.calibration.point_to_polar((100, 50))
        self.assertAlmostEqual(polar.radius_ratio, 0.5)
        self.assertAlmostEqual(polar.angle_degrees, 0)

    def test_segment_from_angle_centers(self) -> None:
        self.assertEqual(self.calibration.segment_from_angle(0), 20)
        self.assertEqual(self.calibration.segment_from_angle(18), 1)
        self.assertEqual(self.calibration.segment_from_angle(36), 18)
        self.assertEqual(self.calibration.segment_from_angle(342), 5)

    def test_radii_must_be_ordered(self) -> None:
        with self.assertRaises(ValueError):
            DartboardRadii(bull_radius_ratio=0.02)

    def test_json_round_trip_shape(self) -> None:
        data = self.calibration.to_dict()
        restored = DartboardCalibration.from_dict(data)
        self.assertEqual(restored.center, (100, 100))
        self.assertEqual(restored.top_direction_point, (100, 0))
        self.assertEqual(restored.double_outer_radius_px, 100)


if __name__ == "__main__":
    unittest.main()
