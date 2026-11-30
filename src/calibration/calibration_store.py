from __future__ import annotations

import json
from pathlib import Path

from scoring.dartboard_model import DartboardCalibration
from utils.file_utils import ensure_parent_dir


def save_calibration(calibration: DartboardCalibration, path: str | Path) -> None:
    target = ensure_parent_dir(path)
    target.write_text(
        json.dumps(calibration.to_dict(), indent=2),
        encoding="utf-8",
    )


def load_calibration(path: str | Path) -> DartboardCalibration:
    source = Path(path)
    data = json.loads(source.read_text(encoding="utf-8"))
    return DartboardCalibration.from_dict(data)


def calibration_exists(path: str | Path) -> bool:
    return Path(path).exists()
