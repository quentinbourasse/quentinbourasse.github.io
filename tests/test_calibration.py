from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from calibration.board_calibrator import ManualCalibrationPoints, build_calibration_from_points
from calibration.calibration_store import load_calibration, save_calibration


class CalibrationTest(unittest.TestCase):
    def test_build_calibration_from_manual_points(self) -> None:
        points = ManualCalibrationPoints()
        points.add_click(100, 100)
        points.add_click(100, 0)
        points.add_click(200, 100)

        calibration = build_calibration_from_points((240, 320, 3), points, camera_id=2)

        self.assertEqual(calibration.camera_id, 2)
        self.assertEqual(calibration.image_width, 320)
        self.assertEqual(calibration.image_height, 240)
        self.assertEqual(calibration.center, (100, 100))
        self.assertEqual(calibration.top_direction_point, (100, 0))
        self.assertEqual(calibration.double_outer_radius_px, 100)

    def test_store_round_trip(self) -> None:
        points = ManualCalibrationPoints((50, 50), (50, 0), (100, 50))
        calibration = build_calibration_from_points((100, 100, 3), points)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "calibration.json"
            save_calibration(calibration, path)
            restored = load_calibration(path)

        self.assertEqual(restored.center, calibration.center)
        self.assertEqual(restored.top_direction_point, calibration.top_direction_point)
        self.assertEqual(restored.double_outer_radius_px, calibration.double_outer_radius_px)


if __name__ == "__main__":
    unittest.main()
