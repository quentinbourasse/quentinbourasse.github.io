from __future__ import annotations

from dataclasses import dataclass, field

from scoring.score_calculator import ScoreResult


@dataclass
class ThrowRecord:
    result: ScoreResult
    manual: bool = False


@dataclass
class FreePlayScore:
    throws: list[ThrowRecord] = field(default_factory=list)

    @property
    def total(self) -> int:
        return sum(record.result.score for record in self.throws)

    def add_throw(self, result: ScoreResult, manual: bool = False) -> None:
        self.throws.append(ThrowRecord(result=result, manual=manual))

    def correct_last_throw(self, result: ScoreResult) -> None:
        if not self.throws:
            self.add_throw(result, manual=True)
            return
        self.throws[-1] = ThrowRecord(result=result, manual=True)

    def reset(self) -> None:
        self.throws.clear()
