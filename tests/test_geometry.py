from __future__ import annotations

import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from utils.geometry import clockwise_angle_degrees, distance


class GeometryTest(unittest.TestCase):
    def test_distance(self) -> None:
        self.assertEqual(distance((0, 0), (3, 4)), 5)

    def test_clockwise_angle_uses_image_coordinates(self) -> None:
        origin = (100, 100)
        top = (100, 0)
        self.assertAlmostEqual(clockwise_angle_degrees(origin, top, (100, 0)), 0)
        self.assertAlmostEqual(clockwise_angle_degrees(origin, top, (200, 100)), 90)
        self.assertAlmostEqual(clockwise_angle_degrees(origin, top, (100, 200)), 180)
        self.assertAlmostEqual(clockwise_angle_degrees(origin, top, (0, 100)), 270)

    def test_center_point_has_zero_angle(self) -> None:
        self.assertEqual(clockwise_angle_degrees((1, 1), (1, 0), (1, 1)), 0)

    def test_reference_must_differ_from_origin(self) -> None:
        with self.assertRaises(ValueError):
            clockwise_angle_degrees((1, 1), (1, 1), (1, 0))


if __name__ == "__main__":
    unittest.main()
