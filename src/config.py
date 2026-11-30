from __future__ import annotations

import os
from dataclasses import dataclass


def _load_dotenv_if_available() -> None:
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    load_dotenv()


def _env_int(name: str, default: int) -> int:
    value = os.getenv(name)
    if value is None or value == "":
        return default
    return int(value)


def _env_bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None or value == "":
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class AppConfig:
    camera_index: int = 0
    camera_width: int = 1280
    camera_height: int = 720
    camera_fps: int = 30
    debug_save_frames: bool = True
    debug_output_dir: str = "data/debug_frames"
    calibration_file: str = "data/calibration/default_calibration.json"
    web_host: str = "127.0.0.1"
    web_port: int = 8000
    web_auth_token: str = ""
    web_max_json_bytes: int = 65536

    @classmethod
    def from_env(cls) -> "AppConfig":
        _load_dotenv_if_available()
        return cls(
            camera_index=_env_int("CAMERA_INDEX", cls.camera_index),
            camera_width=_env_int("CAMERA_WIDTH", cls.camera_width),
            camera_height=_env_int("CAMERA_HEIGHT", cls.camera_height),
            camera_fps=_env_int("CAMERA_FPS", cls.camera_fps),
            debug_save_frames=_env_bool("DEBUG_SAVE_FRAMES", cls.debug_save_frames),
            debug_output_dir=os.getenv("DEBUG_OUTPUT_DIR", cls.debug_output_dir),
            calibration_file=os.getenv("CALIBRATION_FILE", cls.calibration_file),
            web_host=os.getenv("WEB_HOST", cls.web_host),
            web_port=_env_int("WEB_PORT", cls.web_port),
            web_auth_token=os.getenv("WEB_AUTH_TOKEN", cls.web_auth_token),
            web_max_json_bytes=_env_int("WEB_MAX_JSON_BYTES", cls.web_max_json_bytes),
        )
