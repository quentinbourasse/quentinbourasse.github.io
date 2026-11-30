from __future__ import annotations

import importlib.util
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

if importlib.util.find_spec("cv2") is None or importlib.util.find_spec("numpy") is None:
    raise unittest.SkipTest("OpenCV and NumPy are required for synthetic vision tests.")

import cv2
import numpy as np

from scoring.dartboard_model import DartboardCalibration
from vision.dart_detector import DartDetector
from vision.motion_detector import MotionDetector, MotionDetectorConfig


class DartDetectorTest(unittest.TestCase):
    def test_detects_synthetic_new_shape(self) -> None:
        reference = np.zeros((120, 120, 3), dtype=np.uint8)
        current = reference.copy()
        cv2.rectangle(current, (55, 20), (65, 80), (255, 255, 255), -1)

        calibration = DartboardCalibration(
            image_width=120,
            image_height=120,
            center=(60, 60),
            top_direction_point=(60, 0),
            double_outer_radius_px=60,
        )
        detector = DartDetector(
            calibration=calibration,
            motion_detector=MotionDetector(
                MotionDetectorConfig(
                    threshold=10,
                    min_area=20,
                    blur_kernel_size=1,
                    morph_kernel_size=1,
                    dilate_iterations=0,
                )
            ),
        )
        detector.set_reference_frame(reference)

        detection = detector.detect(current)

        self.assertIsNotNone(detection)
        assert detection is not None
        self.assertGreater(detection.contour_area or 0, 20)
        self.assertGreaterEqual(detection.impact_point[0], 55)
        self.assertLessEqual(detection.impact_point[0], 65)
        self.assertGreaterEqual(detection.impact_point[1], 75)
        self.assertLessEqual(detection.impact_point[1], 80)


if __name__ == "__main__":
    unittest.main()
