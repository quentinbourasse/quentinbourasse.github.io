from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from game.game_state import GameMode, GameState
from scoring.dartboard_model import ScoreZone
from scoring.score_calculator import ScoreResult


def result(
    score: int,
    segment: int | None = 20,
    multiplier: int = 1,
    zone: str = ScoreZone.SINGLE,
) -> ScoreResult:
    return ScoreResult(score, segment, multiplier, zone, 0.4, 0)


class GameStateTest(unittest.TestCase):
    def test_new_x01_game_sanitizes_players_and_initializes_scores(self) -> None:
        state = GameState.new_game("301", [" Alice ", "", "Alice"])

        self.assertEqual([player.name for player in state.players], ["Alice", "Player 2", "Alice 2"])
        self.assertEqual(state.mode, GameMode.X01_301)
        self.assertEqual(state.x01_remaining["Alice"], 301)
        self.assertEqual(state.current_player.name, "Alice")

    def test_x01_score_and_turn_rotation(self) -> None:
        state = GameState.new_game("501", ["A", "B"])

        state.add_throw(result(60))
        state.add_throw(result(20))
        state.add_throw(result(1))

        self.assertEqual(state.x01_remaining["A"], 420)
        self.assertEqual(state.current_player.name, "B")
        self.assertEqual(state.darts_thrown_in_turn, 0)

    def test_correction_recalculates_x01_remaining(self) -> None:
        state = GameState.new_game("501", ["A"])

        state.add_throw(result(20))
        state.correct_last_throw(result(60, multiplier=3, zone=ScoreZone.TRIPLE))

        self.assertEqual(state.scores["A"].total, 60)
        self.assertEqual(state.x01_remaining["A"], 441)

    def test_cricket_marks_and_points(self) -> None:
        state = GameState.new_game("CRICKET", ["A", "B"])
        triple_20 = result(60, segment=20, multiplier=3, zone=ScoreZone.TRIPLE)

        state.add_throw(triple_20)
        state.add_throw(triple_20)

        self.assertEqual(state.cricket["A"].marks["20"], 3)
        self.assertEqual(state.cricket["A"].points, 60)
        self.assertEqual(state.cricket["B"].marks["20"], 0)

    def test_cricket_bullseye_counts_two_marks(self) -> None:
        state = GameState.new_game("CRICKET", ["A"])

        state.add_throw(result(50, segment=None, multiplier=0, zone=ScoreZone.BULLSEYE))

        self.assertEqual(state.cricket["A"].marks["BULL"], 2)


if __name__ == "__main__":
    unittest.main()
