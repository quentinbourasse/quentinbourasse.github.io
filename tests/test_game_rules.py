from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from scoring.dartboard_model import ScoreZone
from scoring.game_rules import FreePlayScore
from scoring.score_calculator import ScoreResult


class GameRulesTest(unittest.TestCase):
    def result(self, score: int) -> ScoreResult:
        return ScoreResult(score, 20, 1, ScoreZone.SINGLE, 0.4, 0)

    def test_add_throw_updates_total(self) -> None:
        state = FreePlayScore()
        state.add_throw(self.result(20))
        state.add_throw(self.result(5))

        self.assertEqual(state.total, 25)
        self.assertEqual(len(state.throws), 2)

    def test_correct_last_throw(self) -> None:
        state = FreePlayScore()
        state.add_throw(self.result(20))
        state.correct_last_throw(self.result(1))

        self.assertEqual(state.total, 1)
        self.assertTrue(state.throws[-1].manual)

    def test_correct_empty_state_adds_manual_throw(self) -> None:
        state = FreePlayScore()
        state.correct_last_throw(self.result(18))

        self.assertEqual(state.total, 18)
        self.assertTrue(state.throws[-1].manual)


if __name__ == "__main__":
    unittest.main()
