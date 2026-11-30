from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from config import AppConfig
from scoring.dartboard_model import ScoreZone
from web.app_state import (
    CalibrationClickPayload,
    NewGamePayload,
    WebDartsState,
    WebStateError,
    point_from_payload,
)


class FakeFrame:
    shape = (200, 200, 3)

    def copy(self) -> "FakeFrame":
        return self


class WebStateTest(unittest.TestCase):
    def make_state(self, directory: str) -> WebDartsState:
        return WebDartsState(
            AppConfig(
                calibration_file=str(Path(directory) / "calibration.json"),
                debug_output_dir=str(Path(directory) / "debug"),
            )
        )

    def test_point_from_payload(self) -> None:
        self.assertEqual(point_from_payload({"point": [12.2, 18.7]}), (12, 19))
        with self.assertRaises(WebStateError):
            point_from_payload({})

    def test_calibration_and_manual_score(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            state = self.make_state(directory)
            state.set_latest_frame(FakeFrame())
            status = state.set_calibration_from_payload(
                CalibrationClickPayload(
                    center=(100, 100),
                    top_direction_point=(100, 0),
                    double_outer_point=(200, 100),
                )
            )

            self.assertTrue(status["calibrated"])
            self.assertTrue(Path(directory, "calibration.json").exists())

            status = state.manual_score((100, 100))

        self.assertEqual(status["last_score"]["score"], 50)
        self.assertEqual(status["last_score"]["zone"], ScoreZone.BULLSEYE)
        self.assertEqual(status["total"], 50)

    def test_reference_requires_frame(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            state = self.make_state(directory)
            with self.assertRaises(WebStateError):
                state.set_reference_frame()

    def test_new_game_updates_web_status(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            state = self.make_state(directory)
            status = state.new_game(NewGamePayload(mode="501", player_names=["Ada", "Linus"]))

        self.assertEqual(status["game"]["mode"], "501")
        self.assertEqual(status["game"]["players"][0]["name"], "Ada")
        self.assertEqual(status["game"]["players"][0]["remaining"], 501)
        self.assertEqual(status["game"]["current_player"], "Ada")


if __name__ == "__main__":
    unittest.main()
