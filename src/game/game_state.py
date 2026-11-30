from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from game.player import Player
from scoring.game_rules import FreePlayScore
from scoring.dartboard_model import ScoreZone
from scoring.score_calculator import ScoreResult


class GameMode:
    FREE_PLAY = "FREE_PLAY"
    X01_301 = "301"
    X01_501 = "501"
    CRICKET = "CRICKET"


VALID_GAME_MODES = {
    GameMode.FREE_PLAY,
    GameMode.X01_301,
    GameMode.X01_501,
    GameMode.CRICKET,
}

CRICKET_TARGETS: tuple[str, ...] = ("20", "19", "18", "17", "16", "15", "BULL")
CRICKET_TARGET_VALUES: dict[str, int] = {
    "20": 20,
    "19": 19,
    "18": 18,
    "17": 17,
    "16": 16,
    "15": 15,
    "BULL": 25,
}


@dataclass
class CricketPlayerState:
    marks: dict[str, int] = field(
        default_factory=lambda: {target: 0 for target in CRICKET_TARGETS}
    )
    points: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "marks": dict(self.marks),
            "points": self.points,
            "closed": all(value >= 3 for value in self.marks.values()),
        }


def normalize_game_mode(mode: str) -> str:
    normalized = mode.strip().upper()
    if normalized in {"301", "X01_301"}:
        return GameMode.X01_301
    if normalized in {"501", "X01_501"}:
        return GameMode.X01_501
    if normalized in {"CRICKET", "TACTICS"}:
        return GameMode.CRICKET
    if normalized in {"FREE", "FREE_PLAY", "LIBRE"}:
        return GameMode.FREE_PLAY
    raise ValueError(f"Unsupported game mode: {mode}")


def sanitize_player_names(names: list[str] | tuple[str, ...]) -> list[str]:
    cleaned: list[str] = []
    seen: dict[str, int] = {}
    for index, raw_name in enumerate(names, start=1):
        base_name = raw_name.strip() if raw_name else ""
        if not base_name:
            base_name = f"Player {index}"

        count = seen.get(base_name, 0) + 1
        seen[base_name] = count
        cleaned.append(base_name if count == 1 else f"{base_name} {count}")

    return cleaned or ["Player 1"]


@dataclass
class GameState:
    players: list[Player] = field(default_factory=lambda: [Player("Player 1")])
    mode: str = GameMode.FREE_PLAY
    current_player_index: int = 0
    darts_thrown_in_turn: int = 0
    scores: dict[str, FreePlayScore] = field(default_factory=dict)
    x01_remaining: dict[str, int] = field(default_factory=dict)
    cricket: dict[str, CricketPlayerState] = field(default_factory=dict)
    winner: str | None = None
    last_throw_player_name: str | None = None

    def __post_init__(self) -> None:
        self.mode = normalize_game_mode(self.mode)
        for player in self.players:
            self.scores.setdefault(player.name, FreePlayScore())
        self._reset_mode_state()

    @classmethod
    def new_game(cls, mode: str, player_names: list[str] | tuple[str, ...]) -> "GameState":
        players = [Player(name) for name in sanitize_player_names(player_names)]
        return cls(players=players, mode=normalize_game_mode(mode))

    @property
    def current_player(self) -> Player:
        return self.players[self.current_player_index]

    @property
    def current_score(self) -> FreePlayScore:
        return self.scores[self.current_player.name]

    def add_throw(self, result: ScoreResult, manual: bool = False) -> None:
        if self.winner is not None:
            return

        player_name = self.current_player.name
        self.scores[player_name].add_throw(result, manual=manual)
        self.last_throw_player_name = player_name
        self._apply_result(player_name, result)
        self._advance_after_throw()

    def correct_last_throw(self, result: ScoreResult) -> None:
        if self.last_throw_player_name is None:
            self.add_throw(result, manual=True)
            return

        self.scores[self.last_throw_player_name].correct_last_throw(result)
        self._recalculate_mode_state()

    def reset(self) -> None:
        for score in self.scores.values():
            score.reset()
        self.current_player_index = 0
        self.darts_thrown_in_turn = 0
        self.last_throw_player_name = None
        self.winner = None
        self._reset_mode_state()

    def to_dict(self) -> dict[str, Any]:
        return {
            "mode": self.mode,
            "players": [self._player_to_dict(player) for player in self.players],
            "current_player": self.current_player.name,
            "current_player_index": self.current_player_index,
            "darts_thrown_in_turn": self.darts_thrown_in_turn,
            "winner": self.winner,
        }

    def _player_to_dict(self, player: Player) -> dict[str, Any]:
        free_score = self.scores[player.name]
        payload: dict[str, Any] = {
            "name": player.name,
            "throws": len(free_score.throws),
            "free_total": free_score.total,
        }
        if self.mode in {GameMode.X01_301, GameMode.X01_501}:
            payload["remaining"] = self.x01_remaining[player.name]
        if self.mode == GameMode.CRICKET:
            payload["cricket"] = self.cricket[player.name].to_dict()
        return payload

    def _advance_after_throw(self) -> None:
        self.darts_thrown_in_turn += 1
        if self.darts_thrown_in_turn < 3:
            return

        self.darts_thrown_in_turn = 0
        self.current_player_index = (self.current_player_index + 1) % len(self.players)

    def _reset_mode_state(self) -> None:
        starting_score = self._x01_starting_score()
        self.x01_remaining = {
            player.name: starting_score for player in self.players
        } if starting_score is not None else {}
        self.cricket = {
            player.name: CricketPlayerState() for player in self.players
        } if self.mode == GameMode.CRICKET else {}

    def _recalculate_mode_state(self) -> None:
        self.winner = None
        self._reset_mode_state()
        for player in self.players:
            for record in self.scores[player.name].throws:
                self._apply_result(player.name, record.result)

    def _apply_result(self, player_name: str, result: ScoreResult) -> None:
        if self.mode in {GameMode.X01_301, GameMode.X01_501}:
            self._apply_x01_result(player_name, result)
        elif self.mode == GameMode.CRICKET:
            self._apply_cricket_result(player_name, result)

    def _apply_x01_result(self, player_name: str, result: ScoreResult) -> None:
        remaining = self.x01_remaining[player_name]
        if result.score <= remaining:
            self.x01_remaining[player_name] = remaining - result.score
        if self.x01_remaining[player_name] == 0 and self.winner is None:
            self.winner = player_name

    def _apply_cricket_result(self, player_name: str, result: ScoreResult) -> None:
        target, marks = self._cricket_throw_target(result)
        if target is None or marks <= 0:
            return

        player_state = self.cricket[player_name]
        for _ in range(marks):
            if player_state.marks[target] < 3:
                player_state.marks[target] += 1
            elif self._has_open_opponent_target(player_name, target):
                player_state.points += CRICKET_TARGET_VALUES[target]

        if self._is_cricket_winner(player_name) and self.winner is None:
            self.winner = player_name

    def _cricket_throw_target(self, result: ScoreResult) -> tuple[str | None, int]:
        if result.zone == ScoreZone.BULLSEYE:
            return ("BULL", 2)
        if result.zone == ScoreZone.BULL:
            return ("BULL", 1)
        if result.segment is None or str(result.segment) not in CRICKET_TARGETS:
            return (None, 0)
        return (str(result.segment), max(1, result.multiplier))

    def _has_open_opponent_target(self, player_name: str, target: str) -> bool:
        return any(
            opponent.name != player_name and self.cricket[opponent.name].marks[target] < 3
            for opponent in self.players
        )

    def _is_cricket_winner(self, player_name: str) -> bool:
        player_state = self.cricket[player_name]
        if not all(value >= 3 for value in player_state.marks.values()):
            return False
        return all(
            player_state.points >= self.cricket[opponent.name].points
            for opponent in self.players
            if opponent.name != player_name
        )

    def _x01_starting_score(self) -> int | None:
        if self.mode == GameMode.X01_301:
            return 301
        if self.mode == GameMode.X01_501:
            return 501
        return None
