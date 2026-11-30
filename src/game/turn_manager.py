from __future__ import annotations

from dataclasses import dataclass


@dataclass
class TurnManager:
    darts_per_turn: int = 3
    darts_thrown_in_turn: int = 0

    def record_throw(self) -> bool:
        self.darts_thrown_in_turn += 1
        if self.darts_thrown_in_turn >= self.darts_per_turn:
            self.darts_thrown_in_turn = 0
            return True
        return False

    def reset(self) -> None:
        self.darts_thrown_in_turn = 0
